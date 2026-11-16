import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'
import { cn } from './cn'

const badge = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none',
  {
    variants: {
      tone: {
        neutral: 'border-zinc-800 bg-zinc-900 text-zinc-300',
        positive: 'border-emerald-900/60 bg-emerald-950/40 text-emerald-300',
        warning: 'border-amber-900/60 bg-amber-950/40 text-amber-300',
        danger: 'border-rose-900/60 bg-rose-950/40 text-rose-300',
        info: 'border-sky-900/60 bg-sky-950/40 text-sky-300'
      }
    },
    defaultVariants: { tone: 'neutral' }
  }
)

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badge> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badge({ tone }), className)} {...props} />
}
