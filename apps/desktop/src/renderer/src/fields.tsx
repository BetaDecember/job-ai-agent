import type { ReactNode } from 'react'

export const inputClass =
  'h-8 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus-visible:border-zinc-700 focus-visible:ring-2 focus-visible:ring-emerald-400/40'

export const selectClass =
  'h-8 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200 outline-none focus-visible:border-zinc-700 focus-visible:ring-2 focus-visible:ring-emerald-400/40'

export const textareaClass =
  'w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus-visible:border-zinc-700 focus-visible:ring-2 focus-visible:ring-emerald-400/40'

export function Field({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-zinc-400">{label}</span>
      {children}
      {hint ? <span className="text-[10px] text-zinc-600">{hint}</span> : null}
    </label>
  )
}
