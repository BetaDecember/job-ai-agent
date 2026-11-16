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
import type { Provider } from './types'

export function ProviderCard({
  provider,
  count,
  selected,
  busy,
  keyDraft,
  onSelect,
  onKeyDraft,
  onSaveKey,
  onRemoveKey,
  onRefresh,
  onEdit,
  onDelete
}: {
  provider: Provider
  count: number
  selected: boolean
  busy: string | null
  keyDraft: string
  onSelect: () => void
  onKeyDraft: (value: string) => void
  onSaveKey: () => void
  onRemoveKey: () => void
  onRefresh: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const ready = provider.authStyle === 'none' || provider.hasCredential
  const refreshKey = `refresh:${provider.id}`
  const keyKey = `key:${provider.id}`
  const deleteKey = `delete:${provider.id}`

  return (
    <Card
      className={cn(
        'cursor-pointer transition-colors',
        selected ? 'border-zinc-600 bg-zinc-900/70' : 'hover:border-zinc-700'
      )}
      onClick={onSelect}
    >
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <CardTitle className="truncate">{provider.label}</CardTitle>
            <Badge tone={provider.kind === 'builtin' ? 'neutral' : 'info'}>{provider.kind}</Badge>
          </div>
          <Badge tone={ready ? 'positive' : 'warning'}>
            {provider.authStyle === 'none'
              ? 'no key needed'
              : provider.hasCredential
                ? 'key stored'
                : 'no key'}
          </Badge>
        </div>
        <CardDescription className="truncate font-mono text-[11px]">
          {provider.baseUrl}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-4 text-[11px] text-zinc-500">
          <span>{count} models cached</span>
          <span className="font-mono text-[10px]">
            {provider.discovery === 'static' ? 'manual list' : provider.modelsPath}
          </span>
          <span className="text-zinc-600">{provider.discovery}</span>
        </div>

        {provider.authStyle !== 'none' ? (
          <div className="flex gap-2">
            <input
              className={inputClass}
              type="password"
              value={keyDraft}
              onChange={(event) => onKeyDraft(event.target.value)}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.stopPropagation()
                  onSaveKey()
                }
              }}
              placeholder={provider.hasCredential ? 'Replace API key…' : 'API key…'}
              spellCheck={false}
              autoComplete="off"
            />
            <Button
              size="sm"
              className="h-8"
              onClick={(event) => {
                event.stopPropagation()
                onSaveKey()
              }}
              disabled={busy !== null || keyDraft.trim() === ''}
            >
              {busy === keyKey ? 'Saving…' : 'Save'}
            </Button>
            {provider.hasCredential ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8"
                onClick={(event) => {
                  event.stopPropagation()
                  onRemoveKey()
                }}
                disabled={busy !== null}
              >
                Remove
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={(event) => {
              event.stopPropagation()
              onRefresh()
            }}
            disabled={busy !== null || provider.discovery === 'static'}
          >
            {busy === refreshKey ? 'Fetching…' : 'Refresh models'}
          </Button>
          {provider.kind === 'custom' ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation()
                  onEdit()
                }}
                disabled={busy !== null}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation()
                  onDelete()
                }}
                disabled={busy !== null}
              >
                {busy === deleteKey ? 'Deleting…' : 'Delete'}
              </Button>
            </>
          ) : null}
          {provider.discovery === 'static' ? (
            <span className="text-[10px] text-zinc-600">Declare model ids below</span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
