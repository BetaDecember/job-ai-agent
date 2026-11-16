import { useCallback, useEffect, useState } from 'react'
import type { IpcOutput } from '@job-ai/core'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn
} from '@job-ai/ui'
import { inputClass } from '../fields'
import { EditCard } from './materials/edit-card'
import { QueueSidebar } from './materials/queue-sidebar'
import { STATUS_LABEL, STATUS_TONE } from './materials/status'

type QueueItem = IpcOutput<'tailoring:queue'>['jobs'][number]
type SessionView = IpcOutput<'tailoring:session'>
type Session = SessionView['session']

function errorText(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function MaterialsPage() {
  const [jobs, setJobs] = useState<QueueItem[]>([])
  const [threshold, setThreshold] = useState(70)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [posting, setPosting] = useState<SessionView['posting'] | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [variantName, setVariantName] = useState('')

  const applyView = useCallback((view: SessionView) => {
    setSession(view.session)
    setPosting(view.posting)
    setJobs((current) =>
      current.map((item) =>
        item.posting.id === view.session.jobId ? { ...item, session: view.session } : item
      )
    )
  }, [])

  const loadSession = useCallback(
    async (sessionId: string) => {
      const view = await window.jobai.tailoring.session({ sessionId })
      applyView(view)
    },
    [applyView]
  )

  const selectJob = useCallback(
    async (item: QueueItem) => {
      setSelectedJobId(item.posting.id)
      setPosting(item.posting)
      setSession(null)
      setError(null)
      setNotice(null)
      setVariantName('')
      if (!item.session) return
      setBusy('loading')
      try {
        await loadSession(item.session.id)
      } catch (cause) {
        setError(errorText(cause))
      } finally {
        setBusy(null)
      }
    },
    [loadSession]
  )

  const loadQueue = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await window.jobai.tailoring.queue({ limit: 100 })
      setJobs(result.jobs)
      setThreshold(result.threshold)
      if (!selectedJobId && result.jobs[0]) {
        await selectJob(result.jobs[0])
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setLoading(false)
    }
  }, [selectJob, selectedJobId])

  useEffect(() => {
    void loadQueue()
  }, [])

  const selected = jobs.find((item) => item.posting.id === selectedJobId) ?? null
  const accepted = session?.edits.filter((edit) => edit.state === 'accepted').length ?? 0
  const ungrounded = session?.edits.filter((edit) => edit.state === 'ungrounded').length ?? 0
  const canApply =
    session !== null &&
    accepted > 0 &&
    (session.status === 'draft' || session.status === 'in_review')

  const propose = async () => {
    if (!selected) return
    setBusy('propose')
    setError(null)
    setNotice(null)
    try {
      const view = await window.jobai.tailoring.propose({ jobId: selected.posting.id })
      applyView(view)
      setNotice(
        view.session.edits.length === 0
          ? 'The tailor found no truthful edits for this posting.'
          : `Proposed ${view.session.edits.length} edit${view.session.edits.length === 1 ? '' : 's'}.`
      )
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const decide = async (editId: string, decision: 'accept' | 'decline' | 'reset') => {
    if (!session) return
    setBusy(editId)
    setError(null)
    try {
      applyView(await window.jobai.tailoring.decide({ sessionId: session.id, editId, decision }))
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const createVariant = async () => {
    if (!session) return
    setBusy('apply')
    setError(null)
    try {
      const view = await window.jobai.tailoring.apply({
        sessionId: session.id,
        name: variantName.trim() || undefined
      })
      applyView(view)
      setNotice(`Created “${view.variant.name}”. The base resume was not modified.`)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const draftLetter = async () => {
    if (!session) return
    setBusy('letter')
    setError(null)
    try {
      applyView(await window.jobai.tailoring.coverLetter({ sessionId: session.id }))
      setNotice('Cover letter drafted with sentence-level provenance.')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const exportMaterial = async (target: 'resume' | 'coverLetter', format: 'docx' | 'pdf') => {
    if (!session) return
    setBusy(`export-${target}-${format}`)
    setError(null)
    try {
      const result = await window.jobai.tailoring.export({ sessionId: session.id, target, format })
      if (result.savedPath) setNotice(`Saved ${result.fileName} (${result.bytes} bytes).`)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="flex min-w-0 flex-1">
      <QueueSidebar
        jobs={jobs}
        threshold={threshold}
        loading={loading}
        selectedJobId={selectedJobId}
        onSelect={(item) => void selectJob(item)}
      />

      <section className="min-w-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-[920px] flex-col gap-5">
          {error ? (
            <div className="rounded-md border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-md border border-emerald-900/60 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
              {notice}
            </div>
          ) : null}

          {!posting ? (
            <div className="rounded-md border border-dashed border-zinc-800 px-5 py-16 text-center">
              <p className="text-sm font-medium text-zinc-300">Choose a job to tailor</p>
              <p className="mt-1 text-xs text-zinc-600">
                Each proposal is grounded, shown as a diff, and approved change by change.
              </p>
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-zinc-100">{posting.title}</h2>
                  <p className="text-xs text-zinc-500">
                    {posting.company} ·{' '}
                    {posting.locations.map((location) => location.raw).join(' · ') ||
                      'Location not stated'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {session ? (
                    <Badge tone={STATUS_TONE[session.status]}>{STATUS_LABEL[session.status]}</Badge>
                  ) : null}
                  <Button
                    variant={session ? 'outline' : 'default'}
                    disabled={busy !== null}
                    onClick={() => void propose()}
                  >
                    {busy === 'propose'
                      ? 'Proposing…'
                      : session
                        ? 'Propose again'
                        : 'Propose edits'}
                  </Button>
                </div>
              </header>

              {!session ? (
                <Card>
                  <CardContent className="flex flex-col gap-2 pt-6">
                    <p className="text-xs text-zinc-400">
                      The tailor reads your default resume and the posting, then proposes small
                      block edits. Every sentence must cite evidence from your own material.
                    </p>
                    <p className="text-[10px] text-zinc-600">
                      This action needs a model assigned to the Tailor slot in Providers.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <Card>
                    <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-2">
                      <div>
                        <CardTitle>Review</CardTitle>
                        <CardDescription>
                          {session.counts.proposed} pending · {accepted} accepted ·{' '}
                          {session.counts.declined} declined · {ungrounded} ungrounded
                        </CardDescription>
                      </div>
                      <span className="text-[10px] text-zinc-600">Tailor: {session.model}</span>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 pt-1">
                      {session.groundingReport.notes.length > 0 ? (
                        <div className="rounded border border-zinc-800 bg-zinc-950/50 px-3 py-2">
                          {session.groundingReport.notes.map((note) => (
                            <p key={note} className="text-[10px] text-zinc-500">
                              {note}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      {session.groundingReport.rejected.length > 0 ? (
                        <div className="rounded border border-amber-900/50 bg-amber-950/20 px-3 py-2">
                          <p className="text-[10px] font-medium text-amber-300">
                            Rejected proposals
                          </p>
                          {session.groundingReport.rejected.map((rejection, index) => (
                            <p key={index} className="mt-0.5 text-[10px] text-amber-400/80">
                              {rejection.reason}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>

                  {session.edits.length === 0 ? (
                    <div className="rounded-md border border-dashed border-zinc-800 px-4 py-10 text-center text-xs text-zinc-600">
                      No edits were proposed. The resume may already fit this posting.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {session.edits.map((edit) => (
                        <EditCard
                          key={edit.id}
                          edit={edit}
                          busy={busy !== null}
                          onDecide={(decision) => void decide(edit.id, decision)}
                        />
                      ))}
                    </div>
                  )}

                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle>Resume variant</CardTitle>
                      <CardDescription>
                        Approved edits become a new record. The base resume stays untouched, so you
                        can always propose again.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-wrap items-end gap-3 pt-1">
                      <input
                        className={cn(inputClass, 'max-w-[320px]')}
                        placeholder="Variant name (optional)"
                        value={variantName}
                        onChange={(event) => setVariantName(event.target.value)}
                      />
                      <Button
                        disabled={!canApply || busy !== null}
                        onClick={() => void createVariant()}
                      >
                        {busy === 'apply' ? 'Creating…' : `Create variant (${accepted})`}
                      </Button>
                      {session.resultVariantId ? (
                        <span className="pb-1 text-[10px] text-emerald-400">
                          Variant created · {session.resultVariantId.slice(0, 8)}
                        </span>
                      ) : null}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 pb-2">
                      <div>
                        <CardTitle>Cover letter</CardTitle>
                        <CardDescription>
                          Every sentence carries provenance. Ungrounded sentences are removed and
                          reported.
                        </CardDescription>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void draftLetter()}
                      >
                        {busy === 'letter'
                          ? 'Drafting…'
                          : session.coverLetter
                            ? 'Draft again'
                            : 'Draft cover letter'}
                      </Button>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 pt-1">
                      {session.coverLetter ? (
                        <>
                          <div className="rounded-md border border-zinc-800 bg-zinc-950/70 p-4">
                            <p className="text-[11px] font-medium text-zinc-200">
                              {session.coverLetter.subject}
                            </p>
                            <p className="mt-2 whitespace-pre-wrap text-[11px] leading-relaxed text-zinc-400">
                              {session.coverLetter.body}
                            </p>
                          </div>
                          {session.coverLetter.groundingReport.droppedSentences > 0 ? (
                            <p className="rounded border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-[10px] text-amber-300">
                              Removed {session.coverLetter.groundingReport.droppedSentences}{' '}
                              ungrounded sentence
                              {session.coverLetter.groundingReport.droppedSentences === 1
                                ? ''
                                : 's'}
                              .
                            </p>
                          ) : null}
                          <div className="flex flex-col gap-1">
                            {session.coverLetter.sentences.map((sentence, index) => (
                              <div
                                key={index}
                                className="rounded border border-zinc-800/70 px-2 py-1.5"
                              >
                                <p className="text-[10px] text-zinc-300">{sentence.text}</p>
                                <p className="mt-1 text-[10px] text-zinc-600">
                                  {sentence.evidence.map((quote) => `“${quote}”`).join(' · ')}
                                </p>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="text-[11px] text-zinc-600">
                          No cover letter yet. This action needs a model assigned to the Writer slot
                          in Providers.
                        </p>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle>Export</CardTitle>
                      <CardDescription>
                        DOCX and PDF are generated locally from the approved variant and letter.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2 pt-1">
                      {(['docx', 'pdf'] as const).map((format) => (
                        <Button
                          key={`resume-${format}`}
                          variant="outline"
                          size="sm"
                          disabled={!session.resultVariantId || busy !== null}
                          onClick={() => void exportMaterial('resume', format)}
                        >
                          Resume {format.toUpperCase()}
                        </Button>
                      ))}
                      {(['docx', 'pdf'] as const).map((format) => (
                        <Button
                          key={`letter-${format}`}
                          variant="outline"
                          size="sm"
                          disabled={!session.coverLetter || busy !== null}
                          onClick={() => void exportMaterial('coverLetter', format)}
                        >
                          Letter {format.toUpperCase()}
                        </Button>
                      ))}
                    </CardContent>
                  </Card>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  )
}
