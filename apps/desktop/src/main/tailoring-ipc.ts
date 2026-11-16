import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { createTailor, createWriter, runCoverLetter, runTailoring } from '@job-ai/agents'
import {
  createResumeVariant,
  decideTailoringEdit,
  finishAgentRun,
  getJob,
  getMatch,
  getResumeVariant,
  getSetting,
  latestTailoringSession,
  linkSessionVariant,
  listResumeBlocks,
  listTailoringQueue,
  markSessionExported,
  recordLlmCall,
  saveCoverLetter,
  startAgentRun
} from '@job-ai/db'
import {
  clampThreshold,
  DEFAULT_SCREENING_THRESHOLD,
  SCREENING_THRESHOLD_SETTING
} from '@job-ai/core'
import type { Handle } from './ipc/handle'
import { requireDatabase } from './db'
import { endpointFor } from './provider-access'
import { resolveAgentModel, structuredOutputOf } from './agent-resolution'
import {
  estimateCost,
  exportResumeInput,
  failRun,
  requireSession,
  sessionView,
  tailoringContext,
  toEditWrites,
  writeSession
} from './tailoring-support'
import { materialFileName } from './material-names'
import {
  renderCoverLetterDocx,
  renderCoverLetterPdf,
  renderResumeDocx,
  renderResumePdf,
  type ExportLetter
} from './materials-export'

export function registerTailoringHandlers(handle: Handle): void {
  handle('tailoring:queue', (input) => {
    const db = requireDatabase()
    const stored = getSetting(db, SCREENING_THRESHOLD_SETTING)
    const threshold = stored.found ? clampThreshold(stored.value) : DEFAULT_SCREENING_THRESHOLD
    const context = (() => {
      try {
        return tailoringContext()
      } catch {
        return null
      }
    })()
    if (!context) return { jobs: [], threshold }

    const jobs = listTailoringQueue(db, context.profileHash, input.limit ?? 50).map((item) => ({
      posting: item.posting,
      match: item.match,
      session: latestTailoringSession(db, item.posting.id)
    }))
    return { jobs, threshold }
  })

  handle('tailoring:propose', async (input) => {
    const db = requireDatabase()
    const context = tailoringContext()
    const posting = getJob(db, input.jobId)
    if (!posting) throw new Error('Job not found')
    if (!getMatch(db, input.jobId, context.profileHash)) {
      throw new Error('Screen this job before tailoring it')
    }

    const resolution = resolveAgentModel('tailor')
    if (!resolution.ok) throw new Error(resolution.reason)

    const now = () => new Date().toISOString()
    const runId = startAgentRun(
      db,
      {
        agent: 'tailor',
        jobId: posting.id,
        input: {
          profileHash: context.profileHash,
          baseVariantId: context.variant.id,
          blocks: context.blocks.length,
          model: `${resolution.providerId}/${resolution.modelId}`
        }
      },
      now()
    )

    try {
      const result = await runTailoring({
        profile: context.profile,
        resumeBlocks: context.blocks,
        posting,
        tailor: createTailor({
          endpoint: endpointFor(resolution.provider),
          credential: resolution.credential,
          modelId: resolution.modelId,
          structuredOutput: structuredOutputOf(resolution),
          label: `${resolution.providerId}/${resolution.modelId}`
        })
      })

      const sessionId = writeSession({
        jobId: posting.id,
        context,
        model: result.model,
        edits: toEditWrites(result.edits),
        groundingReport: { rejected: result.rejected, notes: result.notes },
        now: now()
      })

      recordLlmCall(
        db,
        {
          agentRunId: runId,
          provider: resolution.providerId,
          model: resolution.modelId,
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          costUsd: estimateCost(resolution.model, result.usage),
          latencyMs: result.latencyMs,
          status: 'ok'
        },
        now()
      )
      finishAgentRun(
        db,
        {
          id: runId,
          status: 'ok',
          output: {
            sessionId,
            edits: result.edits.length,
            ungrounded: result.edits.filter((edit) => edit.state === 'ungrounded').length,
            rejected: result.rejected.length
          }
        },
        now()
      )

      return sessionView(sessionId)
    } catch (cause) {
      failRun(runId, resolution, cause, now())
      throw cause
    }
  })

  handle('tailoring:session', (input) => sessionView(input.sessionId))

  handle('tailoring:decide', (input) => {
    const session = decideTailoringEdit(
      requireDatabase(),
      input.sessionId,
      input.editId,
      input.decision,
      new Date().toISOString()
    )
    if (!session) throw new Error('Edit not found in this session')
    return sessionView(session.id)
  })

  handle('tailoring:apply', (input) => {
    const db = requireDatabase()
    const session = requireSession(input.sessionId)
    if (session.status === 'variant_created' || session.status === 'exported') {
      throw new Error('A resume variant has already been created for this session')
    }

    const accepted = session.edits.filter((edit) => edit.state === 'accepted')
    if (accepted.length === 0) throw new Error('Accept at least one edit before creating a variant')

    const base = getResumeVariant(db, session.baseVariantId)
    if (!base) throw new Error('The base resume no longer exists')
    const baseBlocks = listResumeBlocks(db, base.id)
    const byBlock = new Map(accepted.map((edit) => [edit.baseBlockId, edit] as const))
    const now = new Date().toISOString()

    const blocks = baseBlocks.map((block) => {
      const edit = byBlock.get(block.id)
      return {
        id: randomUUID(),
        kind: block.kind,
        ordinal: block.ordinal,
        text: edit?.proposedText ?? block.text,
        meta: {
          ...block.meta,
          ...(edit ? { tailoredFrom: block.id, tailoringSessionId: session.id } : {})
        }
      }
    })

    const posting = getJob(db, session.jobId)
    if (!posting) throw new Error('The job for this session no longer exists')
    const name = input.name ?? `${base.name} — ${posting.company}`.slice(0, 160)

    const variant = createResumeVariant(db, {
      id: randomUUID(),
      name,
      sourceFormat: 'generated',
      sourcePath: null,
      isDefault: false,
      blocks,
      now
    })
    linkSessionVariant(db, session.id, variant.id, now)

    return {
      ...sessionView(session.id),
      variant,
      blocks: listResumeBlocks(db, variant.id)
    }
  })

  handle('tailoring:coverLetter', async (input) => {
    const db = requireDatabase()
    const session = requireSession(input.sessionId)
    const context = tailoringContext()
    const posting = getJob(db, session.jobId)
    if (!posting) throw new Error('The job for this session no longer exists')

    const resolution = resolveAgentModel('writer')
    if (!resolution.ok) throw new Error(resolution.reason)

    const resumeBlocks = session.resultVariantId
      ? listResumeBlocks(db, session.resultVariantId)
      : context.blocks
    const now = () => new Date().toISOString()
    const runId = startAgentRun(
      db,
      {
        agent: 'writer',
        jobId: posting.id,
        input: { sessionId: session.id, baseVariantId: session.baseVariantId }
      },
      now()
    )

    try {
      const result = await runCoverLetter({
        profile: context.profile,
        resumeBlocks,
        posting,
        writer: createWriter({
          endpoint: endpointFor(resolution.provider),
          credential: resolution.credential,
          modelId: resolution.modelId,
          structuredOutput: structuredOutputOf(resolution),
          label: `${resolution.providerId}/${resolution.modelId}`
        })
      })

      if (!result.ok) throw new Error(result.reason ?? 'The cover letter failed grounding')

      saveCoverLetter(db, {
        jobId: posting.id,
        sessionId: session.id,
        variantId: session.resultVariantId,
        subject: result.subject,
        body: result.body,
        model: result.model,
        sentences: result.sentences,
        droppedSentences: result.droppedSentences,
        rejected: result.rejected,
        now: now()
      })

      recordLlmCall(
        db,
        {
          agentRunId: runId,
          provider: resolution.providerId,
          model: resolution.modelId,
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          costUsd: estimateCost(resolution.model, result.usage),
          latencyMs: result.latencyMs,
          status: 'ok'
        },
        now()
      )
      finishAgentRun(
        db,
        {
          id: runId,
          status: 'ok',
          output: {
            sessionId: session.id,
            sentences: result.sentences.length,
            dropped: result.droppedSentences
          }
        },
        now()
      )

      return sessionView(session.id)
    } catch (cause) {
      failRun(runId, resolution, cause, now())
      throw cause
    }
  })

  handle('tailoring:export', async (input) => {
    const db = requireDatabase()
    const session = requireSession(input.sessionId)
    const context = tailoringContext()
    const posting = getJob(db, session.jobId)
    if (!posting) throw new Error('The job for this session no longer exists')

    let fileName: string
    let bytes: Uint8Array

    if (input.target === 'resume') {
      if (!session.resultVariantId) {
        throw new Error('Create a resume variant before exporting it')
      }
      const variant = getResumeVariant(db, session.resultVariantId)
      if (!variant) throw new Error('The tailored resume variant no longer exists')
      const blocks = listResumeBlocks(db, variant.id)
      const data = exportResumeInput(context, variant.name, blocks)
      fileName = materialFileName(posting.company, variant.name, input.format)
      bytes = input.format === 'docx' ? await renderResumeDocx(data) : await renderResumePdf(data)
    } else {
      const letter = session.coverLetter
      if (!letter) throw new Error('Draft a cover letter before exporting it')
      const data: ExportLetter = {
        subject: letter.subject,
        body: letter.body,
        date: new Date().toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        }),
        fullName: context.profile.fullName,
        email: context.profile.email,
        phone: context.profile.phone,
        company: posting.company,
        role: posting.title
      }
      fileName = materialFileName(posting.company, 'cover-letter', input.format)
      bytes =
        input.format === 'docx'
          ? await renderCoverLetterDocx(data)
          : await renderCoverLetterPdf(data)
    }

    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
    const options = {
      title: 'Export material',
      defaultPath: path.join(app.getPath('documents'), fileName),
      filters: [
        input.format === 'docx'
          ? { name: 'Word document', extensions: ['docx'] }
          : { name: 'PDF document', extensions: ['pdf'] }
      ]
    }
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)

    if (result.canceled || !result.filePath) {
      return { savedPath: null, fileName: null, bytes: 0 }
    }

    await writeFile(result.filePath, bytes)
    markSessionExported(db, session.id, new Date().toISOString())
    return {
      savedPath: result.filePath,
      fileName: path.basename(result.filePath),
      bytes: bytes.byteLength
    }
  })
}
