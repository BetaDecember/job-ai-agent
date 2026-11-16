import { useMemo } from 'react'
import { diffWords } from '@job-ai/core'
import { cn } from '@job-ai/ui'

export function DiffView({ before, after }: { before: string; after: string }) {
  const segments = useMemo(() => diffWords(before, after), [before, after])

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3 text-[11px] leading-relaxed whitespace-pre-wrap">
      {segments.map((segment, index) => (
        <span
          key={`${segment.kind}-${index}`}
          className={cn(
            segment.kind === 'insert' && 'rounded bg-emerald-950/70 text-emerald-300',
            segment.kind === 'delete' && 'rounded bg-rose-950/70 text-rose-300 line-through'
          )}
        >
          {segment.text}
        </span>
      ))}
    </div>
  )
}
