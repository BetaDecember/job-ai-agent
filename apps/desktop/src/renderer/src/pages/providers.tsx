import { useCallback, useEffect, useMemo, useState } from 'react'
import { agentRoleLabel } from '@job-ai/core'
import { Badge, Button } from '@job-ai/ui'
import { ModelList } from './providers/model-list'
import { ProviderCard } from './providers/provider-card'
import { ProviderForm } from './providers/provider-form'
import { RoleBindings } from './providers/role-bindings'
import { BLANK_FORM, parseModelIds, type ProviderFormState } from './providers/presets'
import { errorText, type Assignment, type Model, type Provider, type Role } from './providers/types'

export function ProvidersPage() {
  const [providers, setProviders] = useState<Provider[]>([])
  const [models, setModels] = useState<Model[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({})
  const [form, setForm] = useState<ProviderFormState>(BLANK_FORM)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [providerList, modelList, assignmentList] = await Promise.all([
      window.jobai.providers.list(),
      window.jobai.models.list({}),
      window.jobai.assignments.list()
    ])
    setProviders(providerList.providers)
    setModels(modelList.models)
    setAssignments(assignmentList.assignments)
    setSelectedId((current) => current ?? providerList.providers[0]?.id ?? null)
  }, [])

  useEffect(() => {
    reload().catch((cause) => setError(errorText(cause)))
  }, [reload])

  const byProvider = useMemo(() => {
    const map = new Map<string, Model[]>()
    for (const model of models) {
      const list = map.get(model.providerId)
      if (list) list.push(model)
      else map.set(model.providerId, [model])
    }
    return map
  }, [models])

  const selected = providers.find((provider) => provider.id === selectedId) ?? null
  const visible = useMemo(() => {
    const list = selected ? (byProvider.get(selected.id) ?? []) : []
    const needle = filter.trim().toLowerCase()
    return needle === ''
      ? list
      : list.filter((model) => model.modelId.toLowerCase().includes(needle))
  }, [selected, byProvider, filter])

  async function run(key: string, task: () => Promise<string | void>): Promise<boolean> {
    setBusy(key)
    setError(null)
    setNotice(null)
    try {
      const message = await task()
      await reload()
      if (typeof message === 'string') setNotice(message)
      return true
    } catch (cause) {
      setError(errorText(cause))
      return false
    } finally {
      setBusy(null)
    }
  }

  function openAddProvider() {
    if (formOpen) {
      closeForm()
      return
    }
    setForm(BLANK_FORM)
    setEditingId(null)
    setFormOpen(true)
  }

  function editProvider(provider: Provider) {
    setForm({
      id: provider.id,
      label: provider.label,
      baseUrl: provider.baseUrl,
      authStyle: provider.authStyle,
      headerName: provider.headerName ?? '',
      modelsPath: provider.modelsPath,
      discovery: provider.discovery,
      modelIds: ''
    })
    setEditingId(provider.id)
    setFormOpen(true)
    setSelectedId(provider.id)
  }

  function closeForm() {
    setForm(BLANK_FORM)
    setEditingId(null)
    setFormOpen(false)
  }

  function saveProvider() {
    return run('provider:save', async () => {
      const draft = {
        id: form.id.trim(),
        label: form.label.trim(),
        baseUrl: form.baseUrl.trim(),
        authStyle: form.authStyle,
        headerName: form.authStyle === 'header' ? form.headerName.trim() : null,
        modelsPath: form.modelsPath.trim() === '' ? '/models' : form.modelsPath.trim(),
        discovery: form.discovery
      }
      await window.jobai.providers.save(draft)

      const modelIds = parseModelIds(form.modelIds)
      if (modelIds.length > 0) {
        await window.jobai.models.declare({ providerId: draft.id, modelIds })
      }

      setSelectedId(draft.id)
      closeForm()

      if (modelIds.length > 0) {
        return `Saved ${draft.label} and declared ${modelIds.length} model${
          modelIds.length === 1 ? '' : 's'
        }.`
      }
      return `Saved ${draft.label}. ${
        draft.discovery === 'static' ? 'Declare its model ids below.' : 'Fetch its models next.'
      }`
    })
  }

  function removeProvider(provider: Provider) {
    return run(`delete:${provider.id}`, async () => {
      await window.jobai.providers.remove({ id: provider.id })
      if (editingId === provider.id) closeForm()
      setSelectedId(null)
      return `Deleted ${provider.label}.`
    })
  }

  function refresh(providerId: string) {
    return run(`refresh:${providerId}`, async () => {
      const result = await window.jobai.models.refresh({ providerId })
      return result.skipped
        ? `${providerId} lists models statically — nothing to fetch.`
        : `Fetched ${result.discovered} models from ${providerId}.`
    })
  }

  function refreshAll() {
    return run('refresh:all', async () => {
      const targets = providers.filter((provider) => provider.discovery === 'discover')
      let discovered = 0
      const failures: string[] = []
      for (const provider of targets) {
        try {
          const result = await window.jobai.models.refresh({ providerId: provider.id })
          discovered += result.discovered
        } catch (cause) {
          failures.push(`${provider.id}: ${errorText(cause)}`)
        }
      }
      if (failures.length > 0) throw new Error(failures.join(' · '))
      return `Fetched ${discovered} models across ${targets.length} providers.`
    })
  }

  function probe(providerId: string, modelId: string) {
    return run(`probe:${providerId}:${modelId}`, async () => {
      const result = await window.jobai.models.probe({ providerId, modelId })
      return `${modelId}: ${result.capability.structuredOutput ?? 'no structured output'}${
        result.capability.supportsTools ? ' · tools' : ' · no tools'
      }`
    })
  }

  function declare(providerId: string, modelIds: string[]) {
    return run(`declare:${providerId}`, async () => {
      const result = await window.jobai.models.declare({ providerId, modelIds })
      return `Declared ${result.declared} model${result.declared === 1 ? '' : 's'} for ${providerId}.`
    })
  }

  function removeModel(providerId: string, modelId: string) {
    return run(`remove:${providerId}:${modelId}`, async () => {
      const result = await window.jobai.models.remove({ providerId, modelId })
      return result.removed
        ? `Removed ${modelId} from ${providerId}.`
        : `${modelId} was not declared manually.`
    })
  }

  function bind(role: Role, raw: string) {
    const label = agentRoleLabel[role]

    if (raw === '') {
      return run(`assign:${role}`, async () => {
        await window.jobai.assignments.clear({ role })
        return `${label} unassigned.`
      })
    }

    const [providerId, modelId] = JSON.parse(raw) as [string, string]
    return run(`assign:${role}`, async () => {
      const result = await window.jobai.assignments.set({ role, providerId, modelId })
      return `${label} → ${result.modelId}`
    })
  }

  function saveKey(provider: Provider) {
    const value = (keyDrafts[provider.id] ?? '').trim()
    if (value === '') return
    return run(`key:${provider.id}`, async () => {
      await window.jobai.secrets.write({ provider: provider.id, label: 'api_key', value })
      setKeyDrafts((current) => ({ ...current, [provider.id]: '' }))
      return `Key stored for ${provider.label}.`
    })
  }

  function removeKey(provider: Provider) {
    return run(`key:${provider.id}`, async () => {
      await window.jobai.secrets.remove({ provider: provider.id, label: 'api_key' })
      return `Key removed for ${provider.label}.`
    })
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-zinc-800 px-6">
        <div className="flex items-center gap-3">
          <h1 className="text-[13px] font-medium text-zinc-200">AI providers</h1>
          <Badge tone="info">Phase 1</Badge>
          <span className="text-[11px] text-zinc-600">
            NIM, OpenRouter, or any OpenAI-compatible endpoint
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={openAddProvider}>
            {formOpen ? 'Close' : 'Add custom provider'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshAll()}
            disabled={busy !== null || providers.length === 0}
          >
            {busy === 'refresh:all' ? 'Fetching…' : 'Refresh all'}
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-[1180px] space-y-5">
          {error ? (
            <div className="rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-md border border-emerald-900/60 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-300">
              {notice}
            </div>
          ) : null}

          {formOpen ? (
            <ProviderForm
              form={form}
              editing={editingId !== null}
              busy={busy}
              onChange={setForm}
              onSave={() => void saveProvider()}
              onClose={closeForm}
            />
          ) : null}

          <div className="grid gap-5 lg:grid-cols-2">
            {providers.map((provider) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                count={byProvider.get(provider.id)?.length ?? 0}
                selected={provider.id === selectedId}
                busy={busy}
                keyDraft={keyDrafts[provider.id] ?? ''}
                onSelect={() => setSelectedId(provider.id)}
                onKeyDraft={(value) =>
                  setKeyDrafts((current) => ({ ...current, [provider.id]: value }))
                }
                onSaveKey={() => void saveKey(provider)}
                onRemoveKey={() => void removeKey(provider)}
                onRefresh={() => void refresh(provider.id)}
                onEdit={() => editProvider(provider)}
                onDelete={() => void removeProvider(provider)}
              />
            ))}
          </div>

          <RoleBindings
            assignments={assignments}
            providers={providers}
            byProvider={byProvider}
            models={models}
            busy={busy}
            onBind={(role, raw) => void bind(role, raw)}
          />

          <ModelList
            key={selected?.id ?? 'none'}
            selected={selected}
            models={visible}
            total={selected ? (byProvider.get(selected.id)?.length ?? 0) : 0}
            filter={filter}
            busy={busy}
            onFilter={setFilter}
            onProbe={probe}
            onDeclare={declare}
            onRemove={removeModel}
          />
        </div>
      </div>
    </main>
  )
}
