import { useEffect, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn
} from '@job-ai/ui'
import { inputClass } from '../../fields'
import { parseModelIds } from './presets'
import { money, tokens, type Model, type Provider } from './types'

export function ModelList({
  selected,
  models,
  total,
  filter,
  busy,
  onFilter,
  onProbe,
  onDeclare,
  onRemove
}: {
  selected: Provider | null
  models: Model[]
  total: number
  filter: string
  busy: string | null
  onFilter: (value: string) => void
  onProbe: (providerId: string, modelId: string) => Promise<boolean>
  onDeclare: (providerId: string, modelIds: string[]) => Promise<boolean>
  onRemove: (providerId: string, modelId: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState('')
  const [declaring, setDeclaring] = useState(false)

  useEffect(() => {
    setDraft('')
  }, [selected?.id])

  async function declare() {
    if (selected === null) return
    const ids = parseModelIds(draft)
    if (ids.length === 0) return

    setDeclaring(true)
    try {
      if (await onDeclare(selected.id, ids)) setDraft('')
    } finally {
      setDeclaring(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <div>
            <CardTitle>
              Models{selected ? <span className="text-zinc-500"> · {selected.label}</span> : null}
            </CardTitle>
            <CardDescription>
              {selected ? `${models.length} of ${total} shown` : 'Select a provider above'}
            </CardDescription>
          </div>
          <input
            className={cn(inputClass, 'max-w-[240px]')}
            value={filter}
            onChange={(event) => onFilter(event.target.value)}
            placeholder="Filter model ids…"
            spellCheck={false}
          />
        </div>
      </CardHeader>
      <CardContent>
        {selected === null ? (
          <p className="text-xs text-zinc-600">No provider selected.</p>
        ) : (
          <>
            <div className="mb-3 rounded-md border border-zinc-800 bg-zinc-900/30 p-2.5">
              <div className="flex gap-2">
                <input
                  className={inputClass}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void declare()
                  }}
                  placeholder="Declare model ids — model-a, model-b"
                  spellCheck={false}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 shrink-0"
                  onClick={() => void declare()}
                  disabled={busy !== null || declaring || draft.trim() === ''}
                >
                  {declaring ? 'Adding…' : 'Declare'}
                </Button>
              </div>
              <p className="mt-1 text-[10px] text-zinc-600">
                Manual ids survive model refreshes and can be bound to any agent role.
              </p>
            </div>

            {models.length === 0 ? (
              <p className="text-xs text-zinc-600">
                {selected.discovery === 'static'
                  ? 'No models declared yet. Add the ids your endpoint serves above.'
                  : 'No cached models. Fetch them, or declare an id manually above.'}
              </p>
            ) : (
              <ul className="max-h-[520px] divide-y divide-zinc-800/60 overflow-y-auto">
                {models.map((model) => {
                  const capability = model.capability
                  const probed = capability.probedAt !== null
                  const probeKey = `probe:${model.providerId}:${model.modelId}`
                  const removeKey = `remove:${model.providerId}:${model.modelId}`

                  return (
                    <li
                      key={`${model.providerId}:${model.modelId}`}
                      className="flex items-center justify-between gap-4 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-mono text-[11px] text-zinc-200">
                            {model.modelId}
                          </span>
                          {!model.available ? <Badge tone="danger">unavailable</Badge> : null}
                          {probed ? (
                            <>
                              <Badge tone={capability.supportsTools ? 'positive' : 'neutral'}>
                                {capability.supportsTools ? 'tools' : 'no tools'}
                              </Badge>
                              <Badge
                                tone={
                                  capability.structuredOutput === 'json_schema'
                                    ? 'positive'
                                    : capability.structuredOutput === 'none'
                                      ? 'warning'
                                      : 'neutral'
                                }
                              >
                                {capability.structuredOutput ?? 'unknown'}
                              </Badge>
                            </>
                          ) : (
                            <span className="text-[10px] text-zinc-600">not probed</span>
                          )}
                        </div>
                        {capability.contextLength !== null ||
                        capability.promptPricePerMillion !== null ||
                        capability.completionPricePerMillion !== null ? (
                          <div className="mt-0.5 flex items-center gap-3 text-[10px] text-zinc-500 tabular-nums">
                            <span>ctx {tokens(capability.contextLength)}</span>
                            <span>in {money(capability.promptPricePerMillion)}</span>
                            <span>out {money(capability.completionPricePerMillion)}</span>
                            <span className="text-zinc-600">{model.source}</span>
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[10px] text-zinc-600">
                            no metadata from provider · {model.source}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void onProbe(model.providerId, model.modelId)}
                          disabled={busy !== null}
                        >
                          {busy === probeKey ? 'Probing…' : 'Probe'}
                        </Button>
                        {model.source === 'declared' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void onRemove(model.providerId, model.modelId)}
                            disabled={busy !== null}
                          >
                            {busy === removeKey ? 'Removing…' : 'Remove'}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
