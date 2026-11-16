import type { IpcOutput } from '@job-ai/core'
import { Badge, cn } from '@job-ai/ui'
import {
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  SESSION_STATUS_LABEL,
  SESSION_STATUS_TONE,
  statusTime
} from './status'

type Summary = IpcOutput<'applications:list'>['sessions'][number]

export function SessionList({
  sessions,
  selectedId,
  onSelect
}: {
  sessions: Summary[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  return (
    <aside className="flex min-h-0 flex-col border-r border-zinc-800">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 px-3">
        <span className="text-[11px] font-medium text-zinc-400">Sessions</span>
        <span className="text-[10px] text-zinc-600">{sessions.length}</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {sessions.length === 0 ? (
          <p className="px-2 py-6 text-[11px] leading-relaxed text-zinc-600">
            No application sessions yet. Open a job in Jobs and choose Application Assist.
          </p>
        ) : (
          <div className="space-y-1">
            {sessions.map((item) => {
              const selected = item.session.id === selectedId
              const applied = item.record?.status === 'applied'

              return (
                <button
                  key={item.session.id}
                  type="button"
                  onClick={() => onSelect(item.session.id)}
                  className={cn(
                    'w-full rounded-md border px-2.5 py-2 text-left transition-colors',
                    selected
                      ? 'border-zinc-700 bg-zinc-900'
                      : 'border-transparent hover:border-zinc-800 hover:bg-zinc-900/60'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-[11px] font-medium leading-snug text-zinc-200">
                      {item.job.title}
                    </span>
                    {item.active ? (
                      <span
                        className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                        title="Live form is open"
                      />
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-zinc-500">{item.job.company}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <Badge tone={SESSION_STATUS_TONE[item.session.status]}>
                      {SESSION_STATUS_LABEL[item.session.status]}
                    </Badge>
                    {applied ? (
                      <Badge tone={APPLICATION_STATUS_TONE.applied}>
                        {APPLICATION_STATUS_LABEL.applied}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[10px] text-zinc-600">
                    {item.counts.filled} filled · {item.counts.proposed} to review
                  </p>
                  <p className="mt-0.5 text-[10px] text-zinc-700">
                    {statusTime(item.session.updatedAt)}
                  </p>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </aside>
  )
}
