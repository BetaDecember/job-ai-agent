import type { ApplicationField } from '@job-ai/core'
import { Badge, Button, cn } from '@job-ai/ui'
import { FIELD_STATE_LABEL, FIELD_STATE_TONE } from './status'

const PROVENANCE_LABEL: Record<ApplicationField['provenance'], string> = {
  profile: 'Profile',
  answer_bank: 'Answer bank',
  generated: 'Generated',
  resume: 'Resume',
  none: 'No source'
}

function explain(field: ApplicationField): string | null {
  if (field.state === 'blocked' || field.state === 'manual' || field.state === 'failed') {
    return field.reason
  }
  if (field.reason && field.state === 'proposed') return field.reason
  return null
}

export function FieldRow({
  field,
  busy,
  onDecide
}: {
  field: ApplicationField
  busy: boolean
  onDecide: (decision: 'approve' | 'reject' | 'reset') => void
}) {
  const decided = field.state === 'approved' || field.state === 'rejected'
  const canDecide = field.state === 'proposed' || decided
  const note = explain(field)
  const confidence = Math.round(field.confidence * 100)

  return (
    <div
      className={cn(
        'rounded-md border px-3 py-2.5',
        field.state === 'filled'
          ? 'border-emerald-900/50 bg-emerald-950/10'
          : field.state === 'blocked'
            ? 'border-rose-900/40 bg-rose-950/10'
            : field.state === 'failed'
              ? 'border-rose-900/50 bg-rose-950/20'
              : 'border-zinc-800 bg-zinc-950/50'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {field.groupLabel && field.groupLabel !== field.label ? (
            <p className="text-[10px] leading-snug text-zinc-500">{field.groupLabel}</p>
          ) : null}
          <p className="text-[11px] font-medium leading-snug text-zinc-200">
            {field.label}
            {field.required ? <span className="ml-1 text-rose-400">*</span> : null}
          </p>
          <p className="mt-0.5 text-[10px] text-zinc-600">
            {field.fieldType}
            {field.provenance !== 'none' ? ` · ${PROVENANCE_LABEL[field.provenance]}` : ''}
            {confidence > 0 ? ` · ${confidence}%` : ''}
          </p>
        </div>
        <Badge tone={FIELD_STATE_TONE[field.state]}>{FIELD_STATE_LABEL[field.state]}</Badge>
      </div>

      {field.proposedValue !== null ? (
        <div className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1.5 text-[11px] leading-relaxed text-zinc-300">
          {field.proposedValue}
        </div>
      ) : null}

      {field.sourceLabel ? (
        <p className="mt-1 text-[10px] text-zinc-600">Source: {field.sourceLabel}</p>
      ) : null}

      {note ? (
        <p
          className={cn(
            'mt-1 text-[10px] leading-relaxed',
            field.state === 'blocked' || field.state === 'failed'
              ? 'text-rose-400/80'
              : 'text-amber-400/80'
          )}
        >
          {note}
        </p>
      ) : null}

      {canDecide ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {field.state === 'proposed' ? (
            <>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => onDecide('approve')}
                className="h-6 px-2 text-[10px]"
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onDecide('reject')}
                className="h-6 px-2 text-[10px]"
              >
                Reject
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onDecide('reset')}
              className="h-6 px-2 text-[10px]"
            >
              Undo decision
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
