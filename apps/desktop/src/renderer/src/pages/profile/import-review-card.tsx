import type { ResumeBlockKind, ResumePreview } from '@job-ai/core'
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { Field, inputClass, selectClass, textareaClass } from '../../fields'

const BLOCK_KINDS: ResumeBlockKind[] = [
  'summary',
  'role',
  'bullet',
  'skill',
  'education',
  'certification'
]

export function ImportReviewCard({
  preview,
  previewName,
  busy,
  onPreviewNameChange,
  onCommit,
  onDiscard,
  onPatchBlock,
  onRemoveBlock,
  onAddBlock
}: {
  preview: ResumePreview
  previewName: string
  busy: string | null
  onPreviewNameChange: (value: string) => void
  onCommit: () => void
  onDiscard: () => void
  onPatchBlock: (id: string, patch: Partial<ResumePreview['blocks'][number]>) => void
  onRemoveBlock: (id: string) => void
  onAddBlock: () => void
}) {
  return (
    <Card className="border-emerald-900/40">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Review import</CardTitle>
          <CardDescription>
            {preview.fileName} · {preview.blocks.length} blocks · {preview.text.length} characters
          </CardDescription>
        </div>
        <div className="flex items-end gap-2">
          <Field label="Resume name">
            <input
              className={cn(inputClass, 'w-52')}
              value={previewName}
              onChange={(event) => onPreviewNameChange(event.target.value)}
            />
          </Field>
          <Button
            onClick={onCommit}
            disabled={
              busy !== null ||
              previewName.trim().length === 0 ||
              preview.blocks.every((block) => block.text.trim().length === 0)
            }
          >
            {busy === 'commit' ? 'Saving…' : 'Save resume'}
          </Button>
          <Button variant="ghost" onClick={onDiscard} disabled={busy !== null}>
            Discard
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {preview.warnings.length > 0 ? (
          <ul className="flex flex-col gap-1 rounded-md border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-300">
            {preview.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        ) : null}

        <div className="flex max-h-[460px] flex-col gap-2 overflow-y-auto pr-1">
          {preview.blocks.map((block) => (
            <div
              key={block.id}
              className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950/60 p-2"
            >
              <div className="flex w-28 shrink-0 flex-col gap-1">
                <select
                  className={selectClass}
                  value={block.kind}
                  onChange={(event) =>
                    onPatchBlock(block.id, {
                      kind: event.target.value as ResumeBlockKind
                    })
                  }
                >
                  {BLOCK_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
                <span className="text-center text-[10px] text-zinc-600">#{block.ordinal}</span>
              </div>
              <textarea
                className={cn(textareaClass, 'min-h-[52px] resize-y')}
                value={block.text}
                onChange={(event) => onPatchBlock(block.id, { text: event.target.value })}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onRemoveBlock(block.id)}
                aria-label="Remove block"
              >
                ✕
              </Button>
            </div>
          ))}
        </div>

        <Button variant="outline" size="sm" className="self-start" onClick={onAddBlock}>
          Add block
        </Button>
      </CardContent>
    </Card>
  )
}
