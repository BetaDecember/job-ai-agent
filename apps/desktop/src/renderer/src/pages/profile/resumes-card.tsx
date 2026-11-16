import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@job-ai/ui'
import type { VariantSummary } from './types'

function BadgePill({ children }: { children: string }) {
  return (
    <span className="rounded-full border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400">
      {children}
    </span>
  )
}

export function ResumesCard({
  variants,
  busy,
  onImport,
  onMakeDefault,
  onRemove
}: {
  variants: VariantSummary[]
  busy: string | null
  onImport: () => void
  onMakeDefault: (variant: VariantSummary) => void
  onRemove: (variant: VariantSummary) => void
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Resumes</CardTitle>
          <CardDescription>
            PDF or DOCX up to 20 MB. Text is split into evidence blocks you can edit.
          </CardDescription>
        </div>
        <Button variant="outline" onClick={onImport} disabled={busy !== null}>
          {busy === 'import' ? 'Reading…' : 'Import resume'}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {variants.length === 0 ? (
          <p className="rounded-md border border-dashed border-zinc-800 px-3 py-6 text-center text-xs text-zinc-600">
            No resumes yet. Import one to give the agents something to work from.
          </p>
        ) : (
          variants.map((variant) => (
            <div
              key={variant.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-medium text-zinc-100">{variant.name}</span>
                  {variant.isDefault ? (
                    <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                      default
                    </span>
                  ) : null}
                </div>
                <span className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                  <BadgePill>{variant.sourceFormat.toUpperCase()}</BadgePill>
                  {variant.blockCount} blocks
                </span>
              </div>
              <div className="flex items-center gap-1">
                {!variant.isDefault ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => onMakeDefault(variant)}
                  >
                    Make default
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => onRemove(variant)}
                >
                  Delete
                </Button>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
