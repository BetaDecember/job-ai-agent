import { useCallback, useEffect, useRef, useState } from 'react'
import type { IpcOutput } from '@job-ai/core'
import { safeHttpUrl } from '@job-ai/core'
import { Badge, Button, cn } from '@job-ai/ui'
import { LivePane } from './applications/live-pane'
import { MappingPanel, type FieldFilter, type Panel } from './applications/mapping-panel'
import { SessionList } from './applications/session-list'
import {
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  errorText,
  SESSION_STATUS_LABEL,
  SESSION_STATUS_TONE
} from './applications/status'

type SessionView = IpcOutput<'applications:session'>
type SessionSummary = IpcOutput<'applications:list'>['sessions'][number]
type Answer = IpcOutput<'applications:answers'>['answers'][number]

export function ApplicationsPage({
  initialJobId,
  onInitialJobHandled
}: {
  initialJobId: string | null
  onInitialJobHandled: () => void
}) {
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [answers, setAnswers] = useState<Answer[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<SessionView | null>(null)
  const [panel, setPanel] = useState<Panel>('fields')
  const [filter, setFilter] = useState<FieldFilter>('all')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    return () => {
      mounted.current = false
    }
  }, [])

  const reportError = useCallback((message: string) => setError(message), [])

  const refreshList = useCallback(async (): Promise<SessionSummary[]> => {
    const result = await window.jobai.applications.list({ limit: 100 })
    if (mounted.current) setSessions(result.sessions)
    return result.sessions
  }, [])

  const loadSession = useCallback(async (sessionId: string): Promise<void> => {
    const detail = await window.jobai.applications.session({ sessionId })
    if (!mounted.current) return
    setView(detail)
    setSelectedId(detail.session.id)
  }, [])

  const selectSession = useCallback(
    async (sessionId: string) => {
      setBusy('load')
      setError(null)
      setNotice(null)
      try {
        await loadSession(sessionId)
      } catch (cause) {
        setError(errorText(cause))
      } finally {
        if (mounted.current) setBusy(null)
      }
    },
    [loadSession]
  )

  const mapSession = useCallback(
    async (sessionId: string): Promise<void> => {
      const mapped = await window.jobai.applications.map({ sessionId })
      if (!mounted.current) return
      setView(mapped)
      await refreshList()
      setNotice(
        `Captured ${mapped.fields.length} control${mapped.fields.length === 1 ? '' : 's'}: ` +
          `${mapped.fields.filter((field) => field.state === 'proposed').length} proposed, ` +
          `${mapped.fields.filter((field) => field.state === 'blocked').length} blocked, ` +
          `${mapped.fields.filter((field) => field.state === 'manual').length} manual.`
      )
    },
    [refreshList]
  )

  const openJob = useCallback(
    async (jobId: string): Promise<void> => {
      setBusy('open')
      setError(null)
      setNotice('Opening the application form…')
      setPanel('fields')
      try {
        const opened = await window.jobai.applications.open({ jobId })
        if (!mounted.current) return
        setView(opened)
        setSelectedId(opened.session.id)
        await refreshList()
        setNotice('Form opened. Capturing accessible controls…')
        await new Promise((resolve) => setTimeout(resolve, 700))
        try {
          await mapSession(opened.session.id)
        } catch (cause) {
          setError(errorText(cause))
          setNotice('The form is open. Wait for it to finish loading, then capture controls again.')
        }
      } catch (cause) {
        setError(errorText(cause))
        setNotice(null)
      } finally {
        if (mounted.current) setBusy(null)
      }
    },
    [mapSession, refreshList]
  )

  const loadAnswers = useCallback(async (): Promise<void> => {
    const result = await window.jobai.applications.answers()
    if (mounted.current) setAnswers(result.answers)
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const [list, bank] = await Promise.all([
          window.jobai.applications.list({ limit: 100 }),
          window.jobai.applications.answers()
        ])
        if (!mounted.current) return
        setSessions(list.sessions)
        setAnswers(bank.answers)

        if (initialJobId) {
          await openJob(initialJobId)
          onInitialJobHandled()
          return
        }

        const first = list.sessions[0]
        if (first) await loadSession(first.session.id)
      } catch (cause) {
        if (mounted.current) setError(errorText(cause))
      } finally {
        if (mounted.current) setLoading(false)
      }
    })()
    // The page is mounted once per visit; the initial job is consumed here.
  }, [])

  const decide = async (
    fieldId: string,
    decision: 'approve' | 'reject' | 'reset'
  ): Promise<void> => {
    if (!view) return
    setBusy(`decide:${fieldId}`)
    setError(null)
    try {
      const next = await window.jobai.applications.decide({
        sessionId: view.session.id,
        fieldId,
        decision
      })
      if (!mounted.current) return
      setView(next)
      await refreshList()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const approveHighConfidence = async (): Promise<void> => {
    if (!view) return
    const confident = view.fields.filter(
      (field) => field.state === 'proposed' && field.confidence >= 0.9
    )
    if (confident.length === 0) {
      setNotice('No undecided field has 90% confidence or better.')
      return
    }
    setBusy('bulk')
    setError(null)
    try {
      await Promise.all(
        confident.map((field) =>
          window.jobai.applications.decide({
            sessionId: view.session.id,
            fieldId: field.id,
            decision: 'approve'
          })
        )
      )
      await loadSession(view.session.id)
      await refreshList()
      setNotice(
        `Approved ${confident.length} high-confidence field${confident.length === 1 ? '' : 's'}.`
      )
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const fillApproved = async (): Promise<void> => {
    if (!view) return
    const approved = view.fields.filter(
      (field) => field.state === 'approved' && field.proposedValue !== null
    )
    if (approved.length === 0) return
    setBusy('fill')
    setError(null)
    setNotice(null)
    try {
      const next = await window.jobai.applications.fill({ sessionId: view.session.id })
      if (!mounted.current) return
      setView(next)
      await refreshList()
      const filled = next.fields.filter((field) => field.state === 'filled').length
      const failed = next.fields.filter((field) => field.state === 'failed').length
      setNotice(
        `Wrote approved values into ${filled} field${filled === 1 ? '' : 's'}.` +
          (failed > 0
            ? ` ${failed} field${failed === 1 ? '' : 's'} failed and can be retried.`
            : '')
      )
    } catch (cause) {
      setError(errorText(cause))
      if (view.session.id) await loadSession(view.session.id).catch(() => undefined)
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const closeForm = async (): Promise<void> => {
    if (!view) return
    if (
      !window.confirm(
        'Close the live form? Entries typed directly into the page will be lost. Nothing has been submitted.'
      )
    ) {
      return
    }
    setBusy('close')
    setError(null)
    try {
      const next = await window.jobai.applications.close({ sessionId: view.session.id })
      if (!mounted.current) return
      setView(next)
      await refreshList()
      setNotice('The live form is closed. The field map and audit trail are kept.')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const markApplied = async (): Promise<void> => {
    if (!view) return
    if (
      !window.confirm(
        'Mark this application as applied? Use this only after you have submitted the form yourself.'
      )
    ) {
      return
    }
    setBusy('applied')
    setError(null)
    try {
      const next = await window.jobai.applications.markApplied({ sessionId: view.session.id })
      if (!mounted.current) return
      setView(next)
      await refreshList()
      setNotice('Marked as applied. Nothing was submitted by Job AI Agent.')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const saveAnswer = async (
    draft: Parameters<typeof window.jobai.applications.answerSave>[0]
  ): Promise<void> => {
    setBusy('answer')
    setError(null)
    try {
      await window.jobai.applications.answerSave(draft)
      await loadAnswers()
      setNotice('Answer saved. It can now match future form questions.')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const deleteAnswer = async (id: string): Promise<void> => {
    if (!window.confirm('Delete this answer from the bank?')) return
    setBusy('answer')
    setError(null)
    try {
      await window.jobai.applications.answerDelete({ id })
      await loadAnswers()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const approvedCount =
    view?.fields.filter((field) => field.state === 'approved' && field.proposedValue !== null)
      .length ?? 0
  const proposedCount = view?.fields.filter((field) => field.state === 'proposed').length ?? 0
  const disabled = busy !== null
  const pageUrl = safeHttpUrl(view?.page.url ?? null)

  return (
    <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b border-zinc-800 px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight">Application Assist</h1>
            <span className="text-[10px] text-zinc-600">Phase 6</span>
          </div>
          <p className="truncate text-[10px] text-zinc-500">
            {view
              ? `${view.job.title} · ${view.job.company}`
              : 'Review every value and submit it yourself.'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {view ? (
            <>
              <Badge tone={SESSION_STATUS_TONE[view.session.status]}>
                {SESSION_STATUS_LABEL[view.session.status]}
              </Badge>
              {view.record ? (
                <Badge tone={APPLICATION_STATUS_TONE[view.record.status]}>
                  {APPLICATION_STATUS_LABEL[view.record.status]}
                </Badge>
              ) : null}
            </>
          ) : null}
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(0,1fr)_380px]">
        <SessionList
          sessions={sessions}
          selectedId={selectedId}
          onSelect={(id) => void selectSession(id)}
        />

        <section className="flex min-h-0 min-w-0 flex-col border-r border-zinc-800">
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  view?.page.active ? 'bg-emerald-400' : 'bg-zinc-600'
                )}
              />
              <span className="text-[11px] text-zinc-400">
                {view?.page.active ? 'Live form' : 'Form not open'}
              </span>
              {view?.page.title ? (
                <span className="truncate text-[10px] text-zinc-600">{view.page.title}</span>
              ) : null}
            </div>
            <div className="flex shrink-0 gap-1.5">
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[10px]"
                disabled={!view || !view.page.active || disabled}
                onClick={() =>
                  view &&
                  void mapSession(view.session.id).catch((cause) => setError(errorText(cause)))
                }
              >
                {busy === 'map' ? 'Capturing…' : 'Capture controls'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[10px]"
                disabled={!view?.page.active || disabled}
                onClick={() => void closeForm()}
              >
                Close form
              </Button>
            </div>
          </div>

          <LivePane
            sessionId={view?.session.id ?? null}
            active={view?.page.active ?? false}
            hasSession={view !== null}
            onOpenFresh={() => {
              if (view) void openJob(view.session.jobId)
            }}
            onError={reportError}
          />

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-950/60 px-3 py-2">
            <div className="flex items-center gap-2 text-[10px] text-zinc-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="font-medium text-zinc-400">Nothing has been submitted.</span>
              <span className="hidden text-zinc-600 xl:inline">
                Review each value, then submit the form yourself.
              </span>
            </div>
            {pageUrl ? (
              <a
                href={pageUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-[10px] text-zinc-500 hover:text-zinc-300"
              >
                Open page in browser ↗
              </a>
            ) : null}
          </div>
        </section>

        <MappingPanel
          view={view}
          answers={answers}
          panel={panel}
          onPanel={setPanel}
          filter={filter}
          onFilter={setFilter}
          loading={loading}
          busy={busy}
          error={error}
          notice={notice}
          approvedCount={approvedCount}
          proposedCount={proposedCount}
          onFill={() => void fillApproved()}
          onApproveHighConfidence={() => void approveHighConfidence()}
          onMarkApplied={() => void markApplied()}
          onDecide={(fieldId, decision) => void decide(fieldId, decision)}
          onSaveAnswer={saveAnswer}
          onDeleteAnswer={deleteAnswer}
        />
      </div>
    </main>
  )
}
