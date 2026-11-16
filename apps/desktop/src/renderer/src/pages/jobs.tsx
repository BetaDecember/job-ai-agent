import { useCallback, useEffect, useState } from 'react'
import type { IpcOutput, MatchVerdict, SourceId } from '@job-ai/core'
import { safeHttpUrl } from '@job-ai/core'
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { Field, inputClass, selectClass } from '../fields'

type JobItem = IpcOutput<'jobs:list'>['jobs'][number]
type Posting = JobItem['posting']
type Match = NonNullable<JobItem['match']>
type ScreeningSummary = IpcOutput<'screening:run'>['summary']

const SOURCE_LABELS: Record<SourceId, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workable: 'Workable',
  remoteok: 'Remote OK',
  remotive: 'Remotive',
  arbeitnow: 'Arbeitnow',
  himalayas: 'Himalayas',
  adzuna: 'Adzuna'
}

const ATTRIBUTION: Partial<Record<SourceId, string>> = {
  adzuna: 'Listings via Adzuna',
  remoteok: 'Listings via Remote OK',
  remotive: 'Listings via Remotive'
}

const VERDICT_LABEL: Record<MatchVerdict, string> = {
  strong: 'Strong fit',
  possible: 'Possible fit',
  weak: 'Weak fit',
  rejected: 'Rejected'
}

const VERDICT_STYLE: Record<MatchVerdict, string> = {
  strong: 'border-emerald-800 bg-emerald-950/50 text-emerald-300',
  possible: 'border-amber-800 bg-amber-950/40 text-amber-300',
  weak: 'border-zinc-700 bg-zinc-900 text-zinc-400',
  rejected: 'border-red-900 bg-red-950/40 text-red-300'
}

function errorText(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

function salaryLabel(posting: Posting): string | null {
  const { min, max, currency, period } = posting.salary
  if (min === null && max === null) return null

  const amount = new Intl.NumberFormat('en', {
    style: currency ? 'currency' : 'decimal',
    currency: currency ?? undefined,
    maximumFractionDigits: 0
  })
  const suffix =
    period === 'year' ? '/yr' : period === 'month' ? '/mo' : period === 'hour' ? '/hr' : ''

  if (min !== null && max !== null && min !== max) {
    return `${amount.format(min)}–${amount.format(max)}${suffix}`
  }
  return `${amount.format(min ?? max ?? 0)}${suffix}`
}

function dateLabel(value: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function locationLabel(posting: Posting): string {
  const raws = posting.locations.map((location) => location.raw)
  if (raws.length === 0) return 'Location not stated'
  return raws.slice(0, 2).join(' · ') + (raws.length > 2 ? ` +${raws.length - 2}` : '')
}

function ScoreBadge({ match }: { match: Match }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-md border px-2 py-1 text-center text-[10px] font-semibold',
        VERDICT_STYLE[match.verdict]
      )}
      title={`${VERDICT_LABEL[match.verdict]} · scored by ${match.scorer}`}
    >
      <span className="block text-sm leading-none">{match.score}</span>
      <span className="mt-0.5 block font-normal">{VERDICT_LABEL[match.verdict]}</span>
    </span>
  )
}

function Signals({ match }: { match: Match }) {
  return (
    <div className="flex flex-col gap-1.5">
      {match.matchedSignals.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {match.matchedSignals.slice(0, 8).map((signal) => (
            <span
              key={signal}
              className="rounded-full border border-emerald-900/70 bg-emerald-950/30 px-1.5 py-0.5 text-[10px] text-emerald-300/90"
            >
              {signal}
            </span>
          ))}
        </div>
      ) : null}
      {match.missingSignals.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {match.missingSignals.slice(0, 8).map((signal) => (
            <span
              key={signal}
              className="rounded-full border border-zinc-800 bg-zinc-900/70 px-1.5 py-0.5 text-[10px] text-zinc-500"
            >
              missing: {signal}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function JobsPage({ onApply }: { onApply: (jobId: string) => void }) {
  const [jobs, setJobs] = useState<JobItem[]>([])
  const [total, setTotal] = useState(0)
  const [scored, setScored] = useState(0)
  const [threshold, setThreshold] = useState(70)
  const [profileHash, setProfileHash] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<SourceId | ''>('')
  const [matchState, setMatchState] = useState<'all' | 'scored' | 'unscored'>('all')
  const [sort, setSort] = useState<'recent' | 'score'>('recent')
  const [minScore, setMinScore] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [screening, setScreening] = useState(false)
  const [summary, setSummary] = useState<ScreeningSummary | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const parsedMin = Number.parseInt(minScore, 10)
      const result = await window.jobai.jobs.list({
        limit: 100,
        query: query.trim() || undefined,
        source: source || undefined,
        matchState,
        sort,
        minScore: Number.isFinite(parsedMin) ? Math.min(100, Math.max(0, parsedMin)) : undefined
      })
      setJobs(result.jobs)
      setTotal(result.total)
      setScored(result.scored)
      setThreshold(result.threshold)
      setProfileHash(result.profileHash)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setLoading(false)
    }
  }, [query, source, matchState, sort, minScore])

  useEffect(() => {
    void load()
  }, [load])

  const screen = async () => {
    setScreening(true)
    setError(null)
    try {
      const result = await window.jobai.screening.run({
        limit: 25,
        threshold
      })
      setSummary(result.summary)
      await load()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setScreening(false)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-zinc-100">Jobs</h1>
              <p className="text-xs text-zinc-500">
                {total === 0
                  ? 'Postings saved by discovery runs appear here.'
                  : `${total} posting${total === 1 ? '' : 's'} matched · ${scored} scored for this profile.`}
              </p>
            </div>
            <Button variant="ghost" onClick={() => void load()} disabled={loading || screening}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </Button>
          </header>

          {error ? (
            <div className="rounded-md border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}

          <Card>
            <CardHeader className="gap-1 pb-3">
              <CardTitle>Screening</CardTitle>
              <CardDescription>
                Hard requirements run first, then the assigned analyst scores what survives. No
                model assigned means a disclosed heuristic score.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-0">
              {profileHash === null ? (
                <p className="rounded-md border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-300">
                  Save your profile before screening jobs.
                </p>
              ) : null}

              <div className="flex flex-wrap items-end gap-3">
                <Field label="Tailoring threshold" hint="Scores at or above this enter the queue.">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className={cn(inputClass, 'w-24')}
                    value={threshold}
                    onChange={(event) => {
                      const parsed = Number.parseInt(event.target.value, 10)
                      setThreshold(Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0)
                    }}
                  />
                </Field>
                <Button onClick={() => void screen()} disabled={screening || profileHash === null}>
                  {screening ? 'Screening…' : 'Screen next 25 unscored'}
                </Button>
                <p className="pb-1 text-[10px] text-zinc-600">
                  Saved matches are never scored twice, so results stay identical for the same
                  profile and resume. Running again re-gates existing matches to the current
                  threshold without re-scoring.
                </p>
              </div>

              {summary ? (
                <div className="flex flex-col gap-1 rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px] text-zinc-400">
                  <span>
                    {summary.screened} scored · {summary.model} by model · {summary.heuristic}{' '}
                    heuristic · {summary.rejected} rejected · {summary.queued} queued at ≥
                    {summary.threshold}
                    {summary.promptTokens + summary.completionTokens > 0
                      ? ` · ${summary.promptTokens + summary.completionTokens} tokens`
                      : ''}
                  </span>
                  {summary.warnings.map((warning) => (
                    <span key={warning} className="text-amber-400/80">
                      {warning}
                    </span>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-wrap items-end gap-3 pt-6">
              <label className="flex min-w-[220px] flex-1 flex-col gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Filter</span>
                <input
                  className={inputClass}
                  placeholder="Title or company"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className="flex w-[170px] flex-col gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Source</span>
                <select
                  className={selectClass}
                  value={source}
                  onChange={(event) => setSource(event.target.value as SourceId | '')}
                >
                  <option value="">All sources</option>
                  {Object.entries(SOURCE_LABELS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex w-[150px] flex-col gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Match state</span>
                <select
                  className={selectClass}
                  value={matchState}
                  onChange={(event) =>
                    setMatchState(event.target.value as 'all' | 'scored' | 'unscored')
                  }
                >
                  <option value="all">All jobs</option>
                  <option value="scored">Scored</option>
                  <option value="unscored">Unscored</option>
                </select>
              </label>
              <label className="flex w-[110px] flex-col gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Min score</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className={inputClass}
                  placeholder="0"
                  value={minScore}
                  onChange={(event) => setMinScore(event.target.value)}
                />
              </label>
              <label className="flex w-[150px] flex-col gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Sort</span>
                <select
                  className={selectClass}
                  value={sort}
                  onChange={(event) => setSort(event.target.value as 'recent' | 'score')}
                >
                  <option value="recent">Newest first</option>
                  <option value="score">Highest score</option>
                </select>
              </label>
            </CardContent>
          </Card>

          {loading && jobs.length === 0 ? (
            <p className="rounded-md border border-dashed border-zinc-800 px-4 py-10 text-center text-xs text-zinc-600">
              Loading saved postings…
            </p>
          ) : jobs.length === 0 ? (
            <div className="rounded-md border border-dashed border-zinc-800 px-4 py-10 text-center">
              <p className="text-sm font-medium text-zinc-300">No jobs here</p>
              <p className="mt-1 text-xs text-zinc-600">
                {scored === 0
                  ? 'Run a search, then screen the postings it saved.'
                  : 'No saved posting matches the current filters.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-3 xl:grid-cols-2">
              {jobs.map(({ posting, match }) => {
                const salary = salaryLabel(posting)
                const posted = dateLabel(posting.postedAt)
                const queued =
                  match !== null && match.score >= threshold && match.verdict !== 'rejected'
                const listingUrl = safeHttpUrl(posting.applyUrl ?? posting.url)

                return (
                  <Card key={posting.id} className="flex flex-col">
                    <CardHeader className="gap-1 pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <CardTitle className="text-sm leading-snug">{posting.title}</CardTitle>
                          <CardDescription className="mt-0.5 truncate">
                            {posting.company}
                          </CardDescription>
                        </div>
                        <div className="flex shrink-0 items-start gap-2">
                          {match ? <ScoreBadge match={match} /> : null}
                          <span className="rounded border border-zinc-800 bg-zinc-900/70 px-1.5 py-0.5 text-[10px] text-zinc-400">
                            {SOURCE_LABELS[posting.source]}
                          </span>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col gap-3 pt-0">
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                        <span>{locationLabel(posting)}</span>
                        {posting.employmentType !== 'unspecified' ? (
                          <span>{posting.employmentType.replace('_', ' ')}</span>
                        ) : null}
                        {salary ? <span className="text-zinc-400">{salary}</span> : null}
                        {posted ? <span>Posted {posted}</span> : null}
                      </div>

                      {match ? (
                        <>
                          <p className="text-[11px] leading-relaxed text-zinc-400">
                            {match.rationale}
                          </p>
                          <Signals match={match} />
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-600">
                            <span>
                              {match.scorer === 'model' ? 'Model' : 'Heuristic'}: {match.model}
                            </span>
                            {queued ? (
                              <span className="text-emerald-400">Queued for tailoring</span>
                            ) : match.verdict === 'rejected' ? (
                              <span className="text-red-400">Did not pass pre-filter</span>
                            ) : (
                              <span>Below the {threshold} tailoring threshold</span>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-[11px] text-zinc-600">Not screened yet.</p>
                      )}

                      <div className="text-[11px] text-zinc-500">
                        {posting.descriptionText ? (
                          <p className="line-clamp-3 leading-relaxed">
                            {posting.descriptionText.slice(0, 360)}
                          </p>
                        ) : (
                          <p className="text-zinc-600">Description queued for enrichment.</p>
                        )}
                      </div>

                      <div className="mt-auto flex items-center justify-between gap-3 border-t border-zinc-900 pt-3">
                        <span className="text-[10px] text-zinc-600">
                          {ATTRIBUTION[posting.source] ??
                            `Source: ${SOURCE_LABELS[posting.source]}`}
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onApply(posting.id)}
                            className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                          >
                            Application Assist →
                          </button>
                          {listingUrl ? (
                            <a
                              href={listingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={cn(
                                'text-[11px] font-medium text-emerald-400 hover:text-emerald-300'
                              )}
                            >
                              Open listing ↗
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
