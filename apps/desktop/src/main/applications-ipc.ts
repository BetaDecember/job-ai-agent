import { randomUUID } from 'node:crypto'
import { app, BrowserWindow } from 'electron'
import { createCopilot, runApplicationMapping } from '@job-ai/agents'
import {
  createApplicationSession,
  decideApplicationField,
  deleteApplicationAnswer,
  getApplicationRecordForJob,
  getApplicationSession,
  getJob,
  getProfile,
  listApplicationAnswers,
  listApplicationAudit,
  listApplicationFields,
  listApplicationSessions,
  listResumeBlocks,
  listResumeVariants,
  markApplicationField,
  profileHashOf,
  recordApplicationAudit,
  recordLlmCall,
  replaceApplicationFields,
  saveApplicationAnswer,
  updateApplicationSession,
  upsertApplicationRecord
} from '@job-ai/db'
import {
  applicationJobFromPosting,
  type ApplicationField,
  type ApplicationFieldCounts,
  type ApplicationSessionView
} from '@job-ai/core'
import type { Handle } from './ipc/handle'
import { requireDatabase } from './db'
import { applicationViews } from './application-view'
import { isAllowedApplicationUrl } from './application-policy'
import { endpointFor, resolveAgentModel, structuredOutputOf } from './agent-resolution'
import { estimateCost } from './tailoring-support'

function now(): string {
  return new Date().toISOString()
}

function countsOf(fields: readonly ApplicationField[]): ApplicationFieldCounts {
  const counts: ApplicationFieldCounts = {
    mapped: fields.length,
    proposed: 0,
    approved: 0,
    rejected: 0,
    filled: 0,
    failed: 0,
    blocked: 0,
    manual: 0
  }
  for (const field of fields) counts[field.state] += 1
  return counts
}

function viewOf(sessionId: string): ApplicationSessionView {
  const db = requireDatabase()
  const session = getApplicationSession(db, sessionId)
  if (!session) throw new Error('Application session not found')
  const posting = getJob(db, session.jobId)
  if (!posting) throw new Error('The job for this application no longer exists')

  const views = applicationViews()
  const active = views.isActive(session.id)
  const info = active ? views.pageInfo() : null

  return {
    session,
    job: applicationJobFromPosting(posting),
    record: getApplicationRecordForJob(db, session.jobId),
    fields: listApplicationFields(db, session.id),
    audit: listApplicationAudit(db, session.id),
    page: {
      url: info?.url ?? session.url,
      title: info?.title ?? session.pageTitle,
      active
    }
  }
}

function closeOtherSession(nextJobId: string): void {
  const db = requireDatabase()
  const views = applicationViews()
  const activeId = views.activeSessionId()
  if (!activeId) return

  const active = getApplicationSession(db, activeId)
  if (!active) {
    views.close()
    return
  }
  if (active.jobId === nextJobId) return

  const info = views.pageInfo()
  views.close()
  updateApplicationSession(
    db,
    active.id,
    {
      status: 'closed',
      url: info?.url ?? active.url,
      pageTitle: info?.title ?? active.pageTitle
    },
    now()
  )
  recordApplicationAudit(db, {
    sessionId: active.id,
    action: 'session_closed',
    detail: { reason: 'Another application form was opened' },
    now: now()
  })
}

export function registerApplicationHandlers(handle: Handle): void {
  handle('applications:list', (input) => {
    const db = requireDatabase()
    const sessions = listApplicationSessions(db, input.limit ?? 50).flatMap((session) => {
      const job = getJob(db, session.jobId)
      if (!job) return []
      const fields = listApplicationFields(db, session.id)
      return [
        {
          session,
          job: applicationJobFromPosting(job),
          record: getApplicationRecordForJob(db, session.jobId),
          counts: countsOf(fields),
          active: applicationViews().isActive(session.id)
        }
      ]
    })
    return { sessions }
  })

  handle('applications:open', async (input) => {
    const db = requireDatabase()
    const posting = getJob(db, input.jobId)
    if (!posting) throw new Error('Job not found')

    const existing = applicationViews().activeSessionId()
    if (existing) {
      const active = getApplicationSession(db, existing)
      if (active?.jobId === posting.id) return viewOf(active.id)
    }

    const url = posting.applyUrl ?? posting.url
    if (!isAllowedApplicationUrl(url, { allowLoopbackHttp: !app.isPackaged })) {
      throw new Error('This posting does not point at a public https application form')
    }

    const profile = getProfile(db)
    if (!profile) throw new Error('Save your profile before opening an application form')
    const base = listResumeVariants(db).find((variant) => variant.isDefault) ?? null
    const blocks = base ? listResumeBlocks(db, base.id) : []
    const profileHash = profileHashOf(profile, blocks)

    const window = BrowserWindow.getAllWindows()[0]
    if (!window || window.isDestroyed()) throw new Error('The main window is not available')

    closeOtherSession(posting.id)

    const sessionId = randomUUID()
    createApplicationSession(db, {
      id: sessionId,
      jobId: posting.id,
      url,
      profileHash,
      now: now()
    })
    recordApplicationAudit(db, {
      sessionId,
      action: 'session_opened',
      detail: { jobId: posting.id, url },
      now: now()
    })

    try {
      const page = await applicationViews().open(window, sessionId, url, (action, detail) => {
        recordApplicationAudit(db, { sessionId, action, detail, now: now() })
      })
      updateApplicationSession(
        db,
        sessionId,
        { url: page.url, pageTitle: page.title, status: 'open' },
        now()
      )
    } catch (cause) {
      updateApplicationSession(db, sessionId, { status: 'failed' }, now())
      recordApplicationAudit(db, {
        sessionId,
        action: 'session_failed',
        detail: { message: cause instanceof Error ? cause.message : String(cause) },
        now: now()
      })
      throw cause
    }

    return viewOf(sessionId)
  })

  handle('applications:session', (input) => viewOf(input.sessionId))

  handle('applications:map', async (input) => {
    const db = requireDatabase()
    const session = getApplicationSession(db, input.sessionId)
    if (!session) throw new Error('Application session not found')
    const posting = getJob(db, session.jobId)
    if (!posting) throw new Error('The job for this application no longer exists')
    const profile = getProfile(db)
    if (!profile) throw new Error('Save your profile before mapping an application form')

    const snapshot = await applicationViews().snapshot(session.id)
    if (snapshot.fields.length === 0) {
      throw new Error(
        'No form controls were found. Wait for the page to finish loading, then capture again.'
      )
    }

    const resolution = resolveAgentModel('copilot')
    const copilot = resolution.ok
      ? createCopilot({
          endpoint: endpointFor(resolution.provider),
          credential: resolution.credential,
          modelId: resolution.modelId,
          structuredOutput: structuredOutputOf(resolution),
          label: `${resolution.providerId}/${resolution.modelId}`,
          timeoutMs: 45_000
        })
      : null

    const result = await runApplicationMapping({
      fields: snapshot.fields,
      profile,
      answers: listApplicationAnswers(db),
      posting,
      copilot
    })

    const stamped = now()
    replaceApplicationFields(db, session.id, result.fields, stamped)
    updateApplicationSession(
      db,
      session.id,
      {
        url: snapshot.url,
        pageTitle: snapshot.title,
        status: 'mapped',
        model: result.model ?? '',
        mapReport: result.report
      },
      stamped
    )
    recordApplicationAudit(db, {
      sessionId: session.id,
      action: 'mapped',
      detail: {
        controls: snapshot.fields.length,
        proposed: result.fields.filter((field) => field.state === 'proposed').length,
        blocked: result.report.blocked,
        manual: result.report.manual,
        local: result.report.local,
        copilot: result.report.copilot,
        model: result.model,
        path: result.path,
        warnings: result.report.warnings
      },
      now: stamped
    })

    if (resolution.ok && result.usage) {
      recordLlmCall(
        db,
        {
          agentRunId: null,
          provider: resolution.providerId,
          model: resolution.modelId,
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          costUsd: estimateCost(resolution.model, {
            ...result.usage,
            totalTokens: result.usage.promptTokens + result.usage.completionTokens
          }),
          latencyMs: 0,
          status: 'ok'
        },
        stamped
      )
    }

    return viewOf(session.id)
  })

  handle('applications:decide', (input) => {
    const db = requireDatabase()
    const field = decideApplicationField(db, input.sessionId, input.fieldId, input.decision, now())
    if (!field) throw new Error('Field not found in this application')

    const action =
      input.decision === 'approve'
        ? 'approved'
        : input.decision === 'reject'
          ? 'rejected'
          : 'field_reset'
    recordApplicationAudit(db, {
      sessionId: input.sessionId,
      fieldId: field.id,
      action,
      detail: {
        label: field.label,
        value: field.proposedValue,
        provenance: field.provenance,
        sourceLabel: field.sourceLabel
      },
      now: now()
    })
    return viewOf(input.sessionId)
  })

  handle('applications:fill', async (input) => {
    const db = requireDatabase()
    const session = getApplicationSession(db, input.sessionId)
    if (!session) throw new Error('Application session not found')

    const fields = listApplicationFields(db, session.id)
    const approved = fields.filter(
      (field) => field.state === 'approved' && field.proposedValue !== null
    )
    if (approved.length === 0) throw new Error('Approve at least one field before filling')

    const stamped = now()
    updateApplicationSession(db, session.id, { status: 'filling' }, stamped)
    recordApplicationAudit(db, {
      sessionId: session.id,
      action: 'fill_started',
      detail: { approved: approved.length },
      now: stamped
    })

    let failed = 0
    const results = await applicationViews().fill(
      session.id,
      approved.map((field) => ({
        backendNodeId: field.backendNodeId,
        fieldType: field.fieldType,
        value: field.proposedValue ?? '',
        label: field.label,
        groupLabel: field.groupLabel
      }))
    )

    for (const [index, result] of results.entries()) {
      const field = approved[index]
      if (!field) continue
      const at = now()
      if (result.ok) {
        markApplicationField(db, session.id, field.id, 'filled', null, at)
        recordApplicationAudit(db, {
          sessionId: session.id,
          fieldId: field.id,
          action: 'filled',
          detail: {
            label: field.label,
            value: field.proposedValue,
            provenance: field.provenance,
            sourceLabel: field.sourceLabel
          },
          now: at
        })
      } else {
        failed += 1
        markApplicationField(db, session.id, field.id, 'failed', result.reason, at)
        recordApplicationAudit(db, {
          sessionId: session.id,
          fieldId: field.id,
          action: 'fill_failed',
          detail: {
            label: field.label,
            value: field.proposedValue,
            reason: result.reason,
            actual: result.actual
          },
          now: at
        })
      }
    }

    updateApplicationSession(db, session.id, { status: failed > 0 ? 'mapped' : 'filled' }, now())
    return viewOf(session.id)
  })

  handle('applications:bounds', (input) => {
    const visible = applicationViews().setBounds(input.sessionId, input.bounds)
    return { visible }
  })

  handle('applications:close', (input) => {
    const db = requireDatabase()
    const session = getApplicationSession(db, input.sessionId)
    if (!session) throw new Error('Application session not found')
    const views = applicationViews()
    const info = views.isActive(session.id) ? views.pageInfo() : null
    if (views.isActive(session.id)) views.close()

    updateApplicationSession(
      db,
      session.id,
      {
        status: 'closed',
        url: info?.url ?? session.url,
        pageTitle: info?.title ?? session.pageTitle
      },
      now()
    )
    recordApplicationAudit(db, {
      sessionId: session.id,
      action: 'session_closed',
      detail: { reason: 'Closed from Application Assist' },
      now: now()
    })
    return viewOf(session.id)
  })

  handle('applications:markApplied', (input) => {
    const db = requireDatabase()
    const session = getApplicationSession(db, input.sessionId)
    if (!session) throw new Error('Application session not found')
    const existing = getApplicationRecordForJob(db, session.jobId)
    const stamped = now()
    upsertApplicationRecord(db, {
      jobId: session.jobId,
      status: 'applied',
      appliedAt: existing?.appliedAt ?? stamped,
      resumeVariantId: existing?.resumeVariantId ?? null,
      coverLetterId: existing?.coverLetterId ?? null,
      notes: existing?.notes ?? null,
      now: stamped
    })
    recordApplicationAudit(db, {
      sessionId: session.id,
      action: 'mark_applied',
      detail: { jobId: session.jobId },
      now: stamped
    })
    return viewOf(session.id)
  })

  handle('applications:answers', () => ({
    answers: listApplicationAnswers(requireDatabase())
  }))

  handle('applications:answerSave', (input) => {
    const { id, ...draft } = input
    const answer = saveApplicationAnswer(requireDatabase(), draft, now(), id)
    return { answer }
  })

  handle('applications:answerDelete', (input) => ({
    deleted: deleteApplicationAnswer(requireDatabase(), input.id)
  }))
}
