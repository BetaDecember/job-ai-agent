import type { SearchPlan } from '@job-ai/core'
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@job-ai/ui'
import type { Compiled, RunResult } from './types'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-2.5 py-2">
      <div className="text-lg font-semibold tabular-nums text-zinc-100">{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-zinc-600">{label}</div>
    </div>
  )
}

export function PlanPreviewCard({
  plan,
  compiled,
  compiling,
  running,
  runResult,
  onRun,
  onOpenJobs
}: {
  plan: SearchPlan | null
  compiled: Compiled | null
  compiling: boolean
  running: boolean
  runResult: RunResult | null
  onRun: () => void
  onOpenJobs?: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan preview</CardTitle>
        <CardDescription>
          {compiling ? 'Compiling…' : 'Compiled locally before anything is fetched.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {compiled ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Targets" value={String(compiled.estimate.targets)} />
              <Stat label="Sources" value={String(compiled.estimate.sources)} />
              <Stat label="Max jobs" value={String(compiled.estimate.maxPostings)} />
            </div>
            {compiled.estimate.needsConfirmation ? (
              <p className="rounded-md border border-amber-900/70 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-300">
                This plan fans out widely enough to deserve a confirmation step before it runs.
              </p>
            ) : null}
            {compiled.estimate.notes.length > 0 ? (
              <ul className="flex flex-col gap-1 text-[11px] leading-relaxed text-zinc-500">
                {compiled.estimate.notes.map((note) => (
                  <li key={note}>· {note}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex flex-col gap-1 border-t border-zinc-900 pt-3">
              <span className="text-[10px] uppercase tracking-wide text-zinc-600">
                Query targets
              </span>
              {compiled.targets.length === 0 ? (
                <span className="text-[11px] text-zinc-600">Nothing to query.</span>
              ) : (
                compiled.targets.map((target, index) => (
                  <span
                    key={`${target.source}-${target.countryCode ?? 'global'}-${index}`}
                    className="truncate text-[11px] text-zinc-400"
                  >
                    {target.source}
                    {target.slug ? ` · ${target.slug}` : ''}
                    {target.countryCode ? ` · ${target.countryCode}` : ''}
                    {` · ${target.titles.join(', ')}`}
                  </span>
                ))
              )}
            </div>
          </>
        ) : (
          <p className="text-[11px] text-zinc-600">
            Add a title, a location and at least one source to compile a plan.
          </p>
        )}
        <Button
          className="w-full"
          onClick={() => void onRun()}
          disabled={!plan || compiling || running}
        >
          {running ? 'Running discovery…' : 'Run discovery'}
        </Button>

        {runResult ? (
          <div className="flex flex-col gap-3 rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wide text-zinc-600">
                Last run · {runResult.run.status}
              </span>
              <span className="text-[10px] text-zinc-600">
                {runResult.result.found} found · {runResult.result.newJobs} new
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Kept" value={String(runResult.result.kept)} />
              <Stat label="Enriched" value={String(runResult.result.enriched)} />
              <Stat label="Pending" value={String(runResult.result.pending)} />
            </div>
            {runResult.health.some((entry) => entry.state === 'degraded') ? (
              <div className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wide text-amber-600">
                  Degraded sources
                </span>
                {runResult.health
                  .filter((entry) => entry.state === 'degraded')
                  .map((entry) => (
                    <span key={entry.id} className="text-[11px] text-amber-300">
                      {entry.id}: {entry.lastError ?? 'unknown error'}
                    </span>
                  ))}
              </div>
            ) : null}
            {runResult.result.warnings.length > 0 ? (
              <details className="text-[11px] text-zinc-500">
                <summary className="cursor-pointer text-zinc-400">
                  {runResult.result.warnings.length} warning
                  {runResult.result.warnings.length === 1 ? '' : 's'}
                </summary>
                <ul className="mt-2 flex max-h-40 flex-col gap-1 overflow-y-auto pr-1">
                  {runResult.result.warnings.map((warning, index) => (
                    <li key={`${warning}-${index}`}>· {warning}</li>
                  ))}
                </ul>
              </details>
            ) : null}
            {onOpenJobs && runResult.result.newJobs > 0 ? (
              <Button variant="outline" size="sm" onClick={onOpenJobs}>
                View saved jobs
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
