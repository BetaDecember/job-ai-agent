import type { IpcOutput } from '@job-ai/core'
import { cn } from '@job-ai/ui'
import { STATUS_LABEL } from './status'

type QueueItem = IpcOutput<'tailoring:queue'>['jobs'][number]

export function QueueSidebar({
  jobs,
  threshold,
  loading,
  selectedJobId,
  onSelect
}: {
  jobs: QueueItem[]
  threshold: number
  loading: boolean
  selectedJobId: string | null
  onSelect: (item: QueueItem) => void
}) {
  return (
    <aside className="flex w-[286px] shrink-0 flex-col border-r border-zinc-800">
      <div className="border-b border-zinc-800 px-4 py-3">
        <h1 className="text-sm font-semibold text-zinc-100">Materials</h1>
        <p className="mt-0.5 text-[10px] leading-relaxed text-zinc-600">
          Jobs at or above the {threshold} screening threshold. The base resume is never modified.
        </p>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {loading ? (
          <p className="px-2 py-6 text-center text-[11px] text-zinc-600">Loading queue…</p>
        ) : jobs.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] leading-relaxed text-zinc-600">
            No jobs in the tailoring queue. Screen postings at or above the threshold on the Jobs
            page first.
          </p>
        ) : (
          <div className="space-y-1">
            {jobs.map((item) => {
              const active = item.posting.id === selectedJobId
              return (
                <button
                  key={item.posting.id}
                  type="button"
                  onClick={() => onSelect(item)}
                  className={cn(
                    'w-full rounded-md border px-2.5 py-2 text-left transition-colors',
                    active
                      ? 'border-zinc-700 bg-zinc-900'
                      : 'border-transparent hover:border-zinc-800 hover:bg-zinc-900/50'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-[11px] font-medium leading-snug text-zinc-200">
                      {item.posting.title}
                    </span>
                    {item.match ? (
                      <span className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {item.match.score}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-zinc-500">
                    {item.posting.company}
                  </p>
                  {item.session ? (
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-zinc-500">
                      <span
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          item.session.status === 'exported' ||
                            item.session.status === 'variant_created'
                            ? 'bg-emerald-400'
                            : item.session.status === 'in_review'
                              ? 'bg-sky-400'
                              : 'bg-zinc-500'
                        )}
                      />
                      {STATUS_LABEL[item.session.status]} · {item.session.counts.accepted} accepted
                    </span>
                  ) : (
                    <span className="mt-1.5 inline-block text-[10px] text-zinc-600">
                      No proposal yet
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </aside>
  )
}
