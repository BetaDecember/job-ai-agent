import type { SourceId } from '@job-ai/core'
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { Field, inputClass } from '../../fields'
import { BOARD_PLACEHOLDERS, BOARD_SOURCES, SOURCES, sourceLabel } from './plan'
import type { Draft } from './types'

export function SourcesCard({
  draft,
  onToggleSource,
  adzunaConfigured,
  boardSlugs,
  onBoardSlugChange,
  onSaveBoards,
  adzunaAppId,
  onAdzunaAppIdChange,
  adzunaAppKey,
  onAdzunaAppKeyChange,
  onSaveAdzuna,
  onClearAdzuna,
  busy,
  running
}: {
  draft: Draft
  onToggleSource: (source: SourceId) => void
  adzunaConfigured: boolean
  boardSlugs: Record<string, string>
  onBoardSlugChange: (source: SourceId, value: string) => void
  onSaveBoards: () => void
  adzunaAppId: string
  onAdzunaAppIdChange: (value: string) => void
  adzunaAppKey: string
  onAdzunaAppKeyChange: (value: string) => void
  onSaveAdzuna: () => void
  onClearAdzuna: () => void
  busy: string | null
  running: boolean
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sources</CardTitle>
        <CardDescription>
          Keyless boards run immediately. Company boards need a slug; Adzuna needs its own app
          credentials.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid gap-2 sm:grid-cols-2">
          {SOURCES.map((source) => {
            const checked = draft.sources.includes(source.id)
            return (
              <label
                key={source.id}
                className={cn(
                  'flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
                  checked
                    ? 'border-zinc-700 bg-zinc-900/60 text-zinc-200'
                    : 'border-zinc-800 text-zinc-400'
                )}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-3.5 accent-emerald-500"
                  checked={checked}
                  onChange={() => onToggleSource(source.id)}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{source.label}</span>
                  <span className="text-[10px] text-zinc-500">
                    {source.id === 'adzuna' && adzunaConfigured
                      ? 'Credentials configured'
                      : source.note}
                  </span>
                </span>
              </label>
            )
          })}
        </div>

        <div className="flex flex-col gap-3 border-t border-zinc-900 pt-4">
          <div>
            <p className="text-xs font-medium text-zinc-300">Company boards</p>
            <p className="mt-0.5 text-[10px] text-zinc-600">
              One or more slugs per source, separated by commas. Stored locally.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {BOARD_SOURCES.map((source) => (
              <Field key={source} label={sourceLabel(source)} hint="comma-separated">
                <input
                  className={inputClass}
                  placeholder={BOARD_PLACEHOLDERS[source]}
                  value={boardSlugs[source] ?? ''}
                  onChange={(event) => onBoardSlugChange(source, event.target.value)}
                />
              </Field>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void onSaveBoards()}
              disabled={busy !== null || running}
            >
              {busy === 'boards' ? 'Saving…' : 'Save boards'}
            </Button>
            <span className="text-[10px] text-zinc-600">
              Enable a board source above to include it in discovery.
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-zinc-900 pt-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-zinc-300">Adzuna credentials</p>
              <p className="mt-0.5 text-[10px] text-zinc-600">
                {adzunaConfigured
                  ? 'App id and app key are in the vault.'
                  : 'Required before Adzuna can fetch anything.'}
              </p>
            </div>
            <span
              className={cn(
                'rounded border px-1.5 py-0.5 text-[10px]',
                adzunaConfigured
                  ? 'border-emerald-900/70 bg-emerald-950/40 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-500'
              )}
            >
              {adzunaConfigured ? 'Configured' : 'Not configured'}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="App ID">
              <input
                className={inputClass}
                type="password"
                autoComplete="off"
                value={adzunaAppId}
                onChange={(event) => onAdzunaAppIdChange(event.target.value)}
              />
            </Field>
            <Field label="App key">
              <input
                className={inputClass}
                type="password"
                autoComplete="off"
                value={adzunaAppKey}
                onChange={(event) => onAdzunaAppKeyChange(event.target.value)}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void onSaveAdzuna()}
              disabled={
                busy !== null ||
                running ||
                adzunaAppId.trim().length === 0 ||
                adzunaAppKey.trim().length === 0
              }
            >
              {busy === 'adzuna' ? 'Saving…' : 'Save credentials'}
            </Button>
            {adzunaConfigured ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onClearAdzuna()}
                disabled={busy !== null || running}
              >
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
