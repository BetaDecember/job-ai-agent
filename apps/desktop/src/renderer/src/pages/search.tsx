import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BoardSlug, SearchPlan, SourceId } from '@job-ai/core'
import { CONNECTOR_BOARDS_SETTING, isBoardSlug, parseBoards } from '@job-ai/core'
import { Button } from '@job-ai/ui'
import { LocationCard } from './search/location-card'
import { PlanPreviewCard } from './search/plan-preview-card'
import { RolesCard } from './search/roles-card'
import { SavedSearchesCard } from './search/saved-searches-card'
import { SourcesCard } from './search/sources-card'
import {
  BOARD_SOURCES,
  blankDraft,
  draftFromPlan,
  locationFrom,
  sourceLabel,
  titlesFrom
} from './search/plan'
import type { Compiled, Draft, RunResult, SavedSearch } from './search/types'

function errorText(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function SearchPage({ onOpenJobs }: { onOpenJobs?: () => void }) {
  const [draft, setDraft] = useState<Draft>(blankDraft)
  const [saved, setSaved] = useState<SavedSearch[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [compiled, setCompiled] = useState<Compiled | null>(null)
  const [compiling, setCompiling] = useState(false)
  const [running, setRunning] = useState(false)
  const [runResult, setRunResult] = useState<RunResult | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [boardSlugs, setBoardSlugs] = useState<Record<string, string>>({})
  const [savedBoards, setSavedBoards] = useState<BoardSlug[]>([])
  const [adzunaAppId, setAdzunaAppId] = useState('')
  const [adzunaAppKey, setAdzunaAppKey] = useState('')
  const [adzunaConfigured, setAdzunaConfigured] = useState(false)

  const load = useCallback(async () => {
    try {
      const result = await window.jobai.searches.list()
      setSaved(result.searches)
    } catch (cause) {
      setError(errorText(cause))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    let active = true

    void Promise.all([
      window.jobai.settings.get({ key: CONNECTOR_BOARDS_SETTING }),
      window.jobai.secrets.list()
    ])
      .then(([setting, secretList]) => {
        if (!active) return

        const boards = parseBoards(setting.value)
        const bySource: Record<string, string[]> = {}
        for (const board of boards) {
          const entries = bySource[board.source] ?? []
          entries.push(board.slug)
          bySource[board.source] = entries
        }

        setSavedBoards(boards)
        setBoardSlugs(
          Object.fromEntries(
            BOARD_SOURCES.map((source) => [source, (bySource[source] ?? []).join(', ')])
          )
        )

        const labels = new Set(
          secretList.secrets
            .filter((entry) => entry.provider === 'adzuna')
            .map((entry) => entry.label)
        )
        setAdzunaConfigured(labels.has('app_id') && labels.has('app_key'))
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause))
      })

    return () => {
      active = false
    }
  }, [])

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }))
  }

  const plan = useMemo<SearchPlan | null>(() => {
    const titles = titlesFrom(draft.titlesText)
    const location = locationFrom(draft)
    const limit = Number.parseInt(draft.maxPerSource, 10)

    if (titles.length === 0 || !location || draft.sources.length === 0) return null
    if (!Number.isFinite(limit) || limit < 1 || limit > 1000) return null

    return {
      titles,
      titleMode: draft.titleMode,
      location,
      datePosted: draft.datePosted,
      sources: draft.sources,
      maxPerSource: limit,
      remoteOnly: draft.remoteOnly
    }
  }, [
    draft.titlesText,
    draft.titleMode,
    draft.datePosted,
    draft.locationKind,
    draft.countryCode,
    draft.continent,
    draft.city,
    draft.cityCountry,
    draft.freeform,
    draft.sources,
    draft.maxPerSource,
    draft.remoteOnly
  ])

  useEffect(() => {
    setRunResult(null)

    if (!plan) {
      setCompiled(null)
      return
    }

    let active = true
    setCompiling(true)

    window.jobai.search
      .compile({ plan, boards: savedBoards })
      .then((result) => {
        if (!active) return
        setCompiled(result)
        setError(null)
      })
      .catch((cause: unknown) => {
        if (!active) return
        setCompiled(null)
        setError(errorText(cause))
      })
      .finally(() => {
        if (active) setCompiling(false)
      })

    return () => {
      active = false
    }
  }, [plan, savedBoards])

  const toggleSource = (source: SourceId) => {
    setDraft((previous) => ({
      ...previous,
      sources: previous.sources.includes(source)
        ? previous.sources.filter((entry) => entry !== source)
        : [...previous.sources, source]
    }))
  }

  const select = (entry: SavedSearch) => {
    setDraft(draftFromPlan(entry.name, entry.plan))
    setEditingId(entry.id)
    setError(null)
    setNotice(null)
  }

  const reset = () => {
    setDraft(blankDraft)
    setEditingId(null)
    setError(null)
    setNotice(null)
  }

  const save = async () => {
    if (!plan) return

    const name = draft.name.trim()
    if (!name) {
      setError('Give this search a name first')
      return
    }

    setBusy('save')
    setError(null)
    setNotice(null)

    try {
      const result = await window.jobai.searches.save({
        id: editingId ?? undefined,
        name,
        plan
      })
      setEditingId(result.id)
      setSaved((previous) => [result, ...previous.filter((entry) => entry.id !== result.id)])
      setNotice(`Saved “${result.name}”`)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (entry: SavedSearch) => {
    if (!window.confirm(`Delete “${entry.name}”?`)) return

    setBusy(entry.id)
    setError(null)
    try {
      await window.jobai.searches.remove({ id: entry.id })
      setSaved((previous) => previous.filter((row) => row.id !== entry.id))
      if (editingId === entry.id) {
        setEditingId(null)
        setDraft(blankDraft)
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const saveBoards = async () => {
    const entries: BoardSlug[] = []
    const seen = new Set<string>()

    for (const source of BOARD_SOURCES) {
      const tokens = (boardSlugs[source] ?? '')
        .split(/[\s,]+/)
        .map((token) => token.trim())
        .filter(Boolean)

      for (const token of tokens) {
        if (!isBoardSlug(token)) {
          setError(
            `“${token}” is not a valid ${sourceLabel(source)} slug. Use letters, digits, dots, dashes or underscores.`
          )
          return
        }

        const key = `${source}:${token.toLowerCase()}`
        if (seen.has(key)) continue
        seen.add(key)
        entries.push({ source, slug: token })
      }
    }

    setBusy('boards')
    setError(null)
    setNotice(null)

    try {
      await window.jobai.settings.set({ key: CONNECTOR_BOARDS_SETTING, value: entries })
      setSavedBoards(entries)
      setNotice(
        entries.length === 0
          ? 'Board configuration cleared.'
          : `Saved ${entries.length} board${entries.length === 1 ? '' : 's'}.`
      )
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const saveAdzuna = async () => {
    const appId = adzunaAppId.trim()
    const appKey = adzunaAppKey.trim()

    if (!appId || !appKey) {
      setError('Enter both the Adzuna app id and app key.')
      return
    }

    setBusy('adzuna')
    setError(null)
    setNotice(null)

    try {
      await window.jobai.secrets.write({
        provider: 'adzuna',
        label: 'app_id',
        value: appId
      })
      await window.jobai.secrets.write({
        provider: 'adzuna',
        label: 'app_key',
        value: appKey
      })
      setAdzunaConfigured(true)
      setAdzunaAppId('')
      setAdzunaAppKey('')
      setNotice('Adzuna credentials saved to the vault.')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const clearAdzuna = async () => {
    if (!window.confirm('Remove the Adzuna app id and app key from the vault?')) return

    setBusy('adzuna')
    setError(null)
    setNotice(null)

    try {
      await Promise.all([
        window.jobai.secrets.remove({ provider: 'adzuna', label: 'app_id' }),
        window.jobai.secrets.remove({ provider: 'adzuna', label: 'app_key' })
      ])
      setAdzunaConfigured(false)
      setNotice('Adzuna credentials removed.')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const run = async () => {
    if (!plan || !compiled) return

    if (compiled.estimate.needsConfirmation) {
      const confirmed = window.confirm(
        `This plan will fetch from ${compiled.estimate.sources} sources across ${compiled.estimate.targets} targets. Run it now?`
      )
      if (!confirmed) return
    }

    setRunning(true)
    setRunResult(null)
    setError(null)
    setNotice(null)

    try {
      const result = await window.jobai.search.run({
        plan,
        savedSearchId: editingId ?? undefined,
        boards: savedBoards
      })
      setRunResult(result)

      const summary = result.result
      if (result.run.status === 'failed') {
        setError(result.run.error ?? 'Discovery failed')
      } else {
        setNotice(
          `Discovery finished: ${summary.found} found, ${summary.kept} kept, ${summary.newJobs} new.`
        )
        void load()
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setRunning(false)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-zinc-100">Search</h1>
              <p className="text-xs text-zinc-500">
                Pick the roles and the location yourself. Plans compile locally, then discovery runs
                against the keyless sources.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={reset} disabled={busy !== null || running}>
                New
              </Button>
              <Button onClick={save} disabled={busy !== null || running || !plan}>
                {busy === 'save' ? 'Saving…' : editingId ? 'Update search' : 'Save search'}
              </Button>
            </div>
          </header>

          {error ? (
            <div className="rounded-md border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-md border border-emerald-900/70 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-300">
              {notice}
            </div>
          ) : null}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex flex-col gap-6">
              <RolesCard draft={draft} onUpdate={update} />
              <LocationCard draft={draft} onUpdate={update} />
              <SourcesCard
                draft={draft}
                onToggleSource={toggleSource}
                adzunaConfigured={adzunaConfigured}
                boardSlugs={boardSlugs}
                onBoardSlugChange={(source, value) =>
                  setBoardSlugs((previous) => ({ ...previous, [source]: value }))
                }
                onSaveBoards={saveBoards}
                adzunaAppId={adzunaAppId}
                onAdzunaAppIdChange={setAdzunaAppId}
                adzunaAppKey={adzunaAppKey}
                onAdzunaAppKeyChange={setAdzunaAppKey}
                onSaveAdzuna={saveAdzuna}
                onClearAdzuna={clearAdzuna}
                busy={busy}
                running={running}
              />
            </div>

            <div className="flex flex-col gap-6">
              <PlanPreviewCard
                plan={plan}
                compiled={compiled}
                compiling={compiling}
                running={running}
                runResult={runResult}
                onRun={run}
                onOpenJobs={onOpenJobs}
              />
              <SavedSearchesCard
                saved={saved}
                editingId={editingId}
                busy={busy}
                running={running}
                onSelect={select}
                onRemove={remove}
              />
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
