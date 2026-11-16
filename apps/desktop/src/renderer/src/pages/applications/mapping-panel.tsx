import type { IpcInput, IpcOutput } from '@job-ai/core'
import { Button, cn } from '@job-ai/ui'
import { selectClass } from '../../fields'
import { AnswerBank } from './answer-bank'
import { FieldRow } from './field-row'

type SessionView = IpcOutput<'applications:session'>
type Answer = IpcOutput<'applications:answers'>['answers'][number]
type Draft = IpcInput<'applications:answerSave'>
export type FieldFilter = 'all' | 'review' | 'approved' | 'attention' | 'done'
export type Panel = 'fields' | 'answers'

const FILTER_LABEL: Record<FieldFilter, string> = {
  all: 'All controls',
  review: 'Needs review',
  approved: 'Approved',
  attention: 'Blocked or manual',
  done: 'Filled or rejected'
}

function matchesFilter(field: SessionView['fields'][number], filter: FieldFilter): boolean {
  if (filter === 'review') return field.state === 'proposed'
  if (filter === 'approved') return field.state === 'approved'
  if (filter === 'attention') {
    return field.state === 'blocked' || field.state === 'manual' || field.state === 'failed'
  }
  if (filter === 'done') return field.state === 'filled' || field.state === 'rejected'
  return true
}

export function MappingPanel({
  view,
  answers,
  panel,
  onPanel,
  filter,
  onFilter,
  loading,
  busy,
  error,
  notice,
  approvedCount,
  proposedCount,
  onFill,
  onApproveHighConfidence,
  onMarkApplied,
  onDecide,
  onSaveAnswer,
  onDeleteAnswer
}: {
  view: SessionView | null
  answers: Answer[]
  panel: Panel
  onPanel: (panel: Panel) => void
  filter: FieldFilter
  onFilter: (filter: FieldFilter) => void
  loading: boolean
  busy: string | null
  error: string | null
  notice: string | null
  approvedCount: number
  proposedCount: number
  onFill: () => void
  onApproveHighConfidence: () => void
  onMarkApplied: () => void
  onDecide: (fieldId: string, decision: 'approve' | 'reject' | 'reset') => void
  onSaveAnswer: (draft: Draft) => Promise<void>
  onDeleteAnswer: (id: string) => Promise<void>
}) {
  const disabled = busy !== null
  const fields = view?.fields.filter((field) => matchesFilter(field, filter)) ?? []

  return (
    <section className="flex min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 px-2">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => onPanel('fields')}
            className={cn(
              'rounded px-2 py-1 text-[11px] transition-colors',
              panel === 'fields'
                ? 'bg-zinc-900 font-medium text-zinc-200'
                : 'text-zinc-500 hover:text-zinc-300'
            )}
          >
            Fields{view ? ` (${view.fields.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onPanel('answers')}
            className={cn(
              'rounded px-2 py-1 text-[11px] transition-colors',
              panel === 'answers'
                ? 'bg-zinc-900 font-medium text-zinc-200'
                : 'text-zinc-500 hover:text-zinc-300'
            )}
          >
            Answer bank ({answers.length})
          </button>
        </div>
        {panel === 'fields' && view ? (
          <Button
            size="sm"
            className="h-7 px-2 text-[10px]"
            disabled={approvedCount === 0 || !view.page.active || disabled}
            onClick={onFill}
          >
            {busy === 'fill' ? 'Filling…' : `Fill ${approvedCount} approved`}
          </Button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error ? (
          <div className="mb-3 rounded-md border border-rose-900/60 bg-rose-950/30 px-2.5 py-2 text-[11px] leading-relaxed text-rose-300">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mb-3 rounded-md border border-zinc-800 bg-zinc-900/50 px-2.5 py-2 text-[11px] leading-relaxed text-zinc-400">
            {notice}
          </div>
        ) : null}

        {loading ? (
          <p className="py-8 text-center text-[11px] text-zinc-600">Loading sessions…</p>
        ) : panel === 'answers' ? (
          <AnswerBank
            answers={answers}
            busy={disabled}
            onSave={onSaveAnswer}
            onDelete={onDeleteAnswer}
          />
        ) : !view ? (
          <p className="rounded-md border border-dashed border-zinc-800 px-3 py-8 text-center text-[11px] leading-relaxed text-zinc-600">
            Select a session or open an application from Jobs.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="rounded-md border border-zinc-800 bg-zinc-950/50 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-500">
                <span>{view.session.mapReport.local} local</span>
                <span>{view.session.mapReport.copilot} Copilot</span>
                <span>{view.session.mapReport.blocked} blocked</span>
                <span>{view.session.mapReport.manual} manual</span>
                <span className="text-zinc-600">{view.session.model || 'Local rules only'}</span>
              </div>
              {view.session.mapReport.warnings.length > 0 ? (
                <div className="mt-1.5 flex flex-col gap-0.5">
                  {view.session.mapReport.warnings.slice(0, 4).map((warning, index) => (
                    <span key={index} className="text-[10px] leading-relaxed text-amber-400/80">
                      {warning}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className={cn(selectClass, 'h-7 w-[170px] text-[10px]')}
                value={filter}
                onChange={(event) => onFilter(event.target.value as FieldFilter)}
              >
                {Object.entries(FILTER_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[10px]"
                disabled={proposedCount === 0 || disabled}
                onClick={onApproveHighConfidence}
              >
                {busy === 'bulk' ? 'Approving…' : 'Approve ≥90%'}
              </Button>
              <Button
                size="sm"
                variant={view.record?.status === 'applied' ? 'outline' : 'ghost'}
                className="h-7 px-2 text-[10px]"
                disabled={disabled || view.record?.status === 'applied'}
                onClick={onMarkApplied}
              >
                {busy === 'applied'
                  ? 'Marking…'
                  : view.record?.status === 'applied'
                    ? 'Applied ✓'
                    : 'Mark as applied'}
              </Button>
            </div>

            {fields.length === 0 ? (
              <p className="rounded-md border border-dashed border-zinc-800 px-3 py-8 text-center text-[11px] text-zinc-600">
                Nothing in this view.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {fields.map((field) => (
                  <FieldRow
                    key={field.id}
                    field={field}
                    busy={busy === `decide:${field.id}`}
                    onDecide={(decision) => onDecide(field.id, decision)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
