import type { IpcOutput } from '@job-ai/core'
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { DiffView } from './diff-view'

type Edit = IpcOutput<'tailoring:session'>['session']['edits'][number]

const EDIT_LABEL: Record<Edit['kind'], string> = {
  summary: 'Summary',
  role: 'Role',
  bullet: 'Bullet',
  skill: 'Skill',
  education: 'Education',
  certification: 'Certification'
}

export function EditCard({
  edit,
  busy,
  onDecide
}: {
  edit: Edit
  busy: boolean
  onDecide: (decision: 'accept' | 'decline' | 'reset') => void
}) {
  const grounded = edit.state === 'proposed' || edit.state === 'accepted'

  return (
    <Card className={cn(edit.state === 'ungrounded' && 'border-rose-900/60')}>
      <CardHeader className="flex-row items-center justify-between gap-3 pb-2">
        <div className="flex items-center gap-2">
          <CardTitle className="text-xs">{EDIT_LABEL[edit.kind]}</CardTitle>
          <span className="text-[10px] text-zinc-600">block {edit.ordinal + 1}</span>
        </div>
        <Badge
          tone={
            edit.state === 'accepted'
              ? 'positive'
              : edit.state === 'declined'
                ? 'neutral'
                : edit.state === 'ungrounded'
                  ? 'danger'
                  : 'warning'
          }
        >
          {edit.state}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-1">
        <DiffView before={edit.originalText} after={edit.proposedText} />
        <p className="text-[11px] leading-relaxed text-zinc-400">{edit.rationale}</p>

        <div className="flex flex-col gap-1">
          {edit.groundingReport.sentences.map((sentence, index) => (
            <div key={index} className="rounded border border-zinc-800/70 px-2 py-1.5">
              <div className="flex items-start gap-2">
                <span
                  className={cn(
                    'mt-0.5 shrink-0 text-[10px]',
                    sentence.grounded ? 'text-emerald-400' : 'text-rose-400'
                  )}
                >
                  {sentence.grounded ? '●' : '×'}
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] text-zinc-300">{sentence.text}</p>
                  {sentence.evidence.length > 0 ? (
                    <p className="mt-1 text-[10px] text-zinc-600">
                      Evidence: {sentence.evidence.map((quote) => `“${quote}”`).join(' · ')}
                    </p>
                  ) : null}
                  {sentence.reason ? (
                    <p
                      className={cn(
                        'mt-1 text-[10px]',
                        sentence.grounded ? 'text-amber-400/80' : 'text-rose-400'
                      )}
                    >
                      {sentence.reason}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {grounded && edit.state === 'proposed' ? (
            <Button size="sm" disabled={busy} onClick={() => onDecide('accept')}>
              Accept change
            </Button>
          ) : null}
          {edit.state === 'accepted' ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide('reset')}>
              Undo acceptance
            </Button>
          ) : null}
          {edit.state === 'proposed' ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide('decline')}>
              Keep original
            </Button>
          ) : null}
          {edit.state === 'declined' ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide('reset')}>
              Reconsider
            </Button>
          ) : null}
          {edit.state === 'ungrounded' ? (
            <span className="text-[10px] text-rose-400">
              This proposal invented or could not prove a fact, so it cannot be accepted.
            </span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
