import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import type { SavedSearch } from './types'

export function SavedSearchesCard({
  saved,
  editingId,
  busy,
  running,
  onSelect,
  onRemove
}: {
  saved: SavedSearch[]
  editingId: string | null
  busy: string | null
  running: boolean
  onSelect: (entry: SavedSearch) => void
  onRemove: (entry: SavedSearch) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Saved searches</CardTitle>
        <CardDescription>{saved.length} saved</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {saved.length === 0 ? (
          <p className="rounded-md border border-dashed border-zinc-800 px-3 py-5 text-center text-[11px] text-zinc-600">
            No saved searches yet.
          </p>
        ) : (
          saved.map((entry) => (
            <div
              key={entry.id}
              className={cn(
                'flex items-center justify-between gap-2 rounded-md border px-3 py-2',
                editingId === entry.id ? 'border-zinc-700 bg-zinc-900/60' : 'border-zinc-800'
              )}
            >
              <button
                type="button"
                className="flex min-w-0 flex-col gap-0.5 text-left"
                onClick={() => onSelect(entry)}
              >
                <span className="truncate text-xs font-medium text-zinc-200">{entry.name}</span>
                <span className="truncate text-[10px] text-zinc-500">
                  {entry.plan.titles.join(', ')} · {entry.plan.sources.length} sources
                </span>
              </button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy !== null || running}
                onClick={() => void onRemove(entry)}
              >
                Delete
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
