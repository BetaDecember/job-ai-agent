import type { SourceId, QueryTarget, SearchPlan, PlanEstimate } from '../domain/search-plan'
import { countriesInContinent } from '../domain/location'

export interface BoardSlug {
  source: SourceId
  slug: string
}

export interface CompileOptions {
  /** Boards the user has added. Board-scoped sources without one are skipped. */
  boards?: readonly BoardSlug[]
}

export interface CompiledPlan {
  targets: QueryTarget[]
  estimate: PlanEstimate
}

const GLOBAL_SOURCES: readonly SourceId[] = ['remoteok', 'remotive', 'arbeitnow', 'himalayas']

const BOARD_SOURCES: readonly SourceId[] = ['greenhouse', 'lever', 'ashby', 'workable']
const COUNTRY_SOURCE: SourceId = 'adzuna'
const BOARD_SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export function isBoardSlug(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= 200 && BOARD_SLUG_PATTERN.test(trimmed)
}

/**
 * Reads persisted board configuration. Malformed entries are dropped rather
 * than blocking a search; the Sources UI can rewrite the setting.
 */
export function parseBoards(value: unknown): BoardSlug[] {
  if (!Array.isArray(value)) return []

  const boards: BoardSlug[] = []
  const seen = new Set<string>()

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const source = record.source
    const slug = record.slug
    if (typeof source !== 'string' || typeof slug !== 'string') continue
    if (!(BOARD_SOURCES as readonly string[]).includes(source)) continue

    const trimmed = slug.trim()
    if (!isBoardSlug(trimmed)) continue

    const key = `${source}:${trimmed.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    boards.push({ source: source as SourceId, slug: trimmed })
  }

  return boards
}

function countriesFor(plan: SearchPlan): string[] {
  const location = plan.location

  if (location.kind === 'country') return [location.countryCode]
  if (location.kind === 'continent') return countriesInContinent(location.continent)
  if (location.kind === 'city' && location.countryCode) return [location.countryCode]

  return []
}

export function compilePlan(plan: SearchPlan, options: CompileOptions = {}): CompiledPlan {
  const targets: QueryTarget[] = []
  const notes: string[] = []
  const boards = options.boards ?? []

  for (const source of new Set(plan.sources)) {
    if (GLOBAL_SOURCES.includes(source)) {
      targets.push({
        source,
        titles: plan.titles,
        titleMode: plan.titleMode,
        limit: plan.maxPerSource
      })
      continue
    }

    if (BOARD_SOURCES.includes(source)) {
      const matching = boards.filter((board) => board.source === source)
      for (const board of matching) {
        targets.push({
          source,
          slug: board.slug,
          titles: plan.titles,
          titleMode: plan.titleMode,
          limit: plan.maxPerSource
        })
      }
      if (matching.length === 0) {
        notes.push(`${source} was skipped: it needs a board slug.`)
      }
      continue
    }

    if (source === COUNTRY_SOURCE) {
      const countries = countriesFor(plan)

      if (countries.length === 0) {
        notes.push('Adzuna was skipped: it needs a country, continent or a city with a country.')
        continue
      }

      if (countries.length > 4) {
        notes.push(
          `Adzuna will fan out across ${countries.length} countries, one request per title per country.`
        )
      }

      for (const countryCode of countries) {
        for (const title of plan.titles) {
          targets.push({
            source,
            titles: [title],
            titleMode: 'any',
            countryCode,
            limit: plan.maxPerSource,
            query: title
          })
        }
      }
    }
  }

  if (plan.remoteOnly) {
    notes.push('Postings are limited to remote or unverified-remote roles.')
  }

  const adzunaCountries = new Set(
    targets.filter((target) => target.source === COUNTRY_SOURCE).map((target) => target.countryCode)
  )

  const estimate: PlanEstimate = {
    targets: targets.length,
    sources: new Set(targets.map((target) => target.source)).size,
    maxPostings: targets.reduce((total, target) => total + target.limit, 0),
    needsConfirmation:
      adzunaCountries.size > 1 ||
      (plan.location.kind === 'continent' && targets.length > 4) ||
      targets.length > 12,
    notes
  }

  return { targets, estimate }
}
