import type { IpcOutput } from '@job-ai/core'

export type TailoringSessionStatus = IpcOutput<'tailoring:session'>['session']['status']

export const STATUS_LABEL: Record<TailoringSessionStatus, string> = {
  draft: 'Draft',
  in_review: 'In review',
  variant_created: 'Variant ready',
  exported: 'Exported'
}

export const STATUS_TONE: Record<
  TailoringSessionStatus,
  'neutral' | 'info' | 'positive' | 'warning'
> = {
  draft: 'neutral',
  in_review: 'info',
  variant_created: 'positive',
  exported: 'positive'
}
