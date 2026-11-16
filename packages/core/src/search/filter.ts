import type { JobLocation, JobPosting } from '../domain/job'
import type { DatePosted, SearchPlan, TitleMode } from '../domain/search-plan'
import { matchesScope, type ScopeCompatibility } from '../domain/location'

export interface KeptPosting {
  posting: JobPosting
  compatibility: ScopeCompatibility
  location: JobLocation | null
  unverified: boolean
}

export type RejectReason = 'title' | 'date' | 'location' | 'remote'

export interface RejectedPosting {
  posting: JobPosting
  reason: RejectReason
}

export interface FilterResult {
  kept: KeptPosting[]
  rejected: RejectedPosting[]
}

const STOP_WORDS = new Set(['and', 'or', 'of', 'the', 'a', 'an', 'for', 'to', 'in'])

function titleTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
}

/**
 * A posting title matches a wanted title when every meaningful word of the
 * wanted title appears in it. "Software Engineer" matches "Staff Software
 * Engineer"; "Senior Software Engineer" does not.
 */
export function titleMatches(postingTitle: string, titles: string[], mode: TitleMode): boolean {
  const available = new Set(titleTokens(postingTitle))

  const matches = (wanted: string) => {
    const tokens = titleTokens(wanted)
    return tokens.length > 0 && tokens.every((token) => available.has(token))
  }

  return mode === 'all' ? titles.every(matches) : titles.some(matches)
}

function windowMs(datePosted: DatePosted): number | null {
  if (datePosted === '24h') return 24 * 60 * 60 * 1000
  if (datePosted === '7d') return 7 * 24 * 60 * 60 * 1000
  if (datePosted === '30d') return 30 * 24 * 60 * 60 * 1000
  return null
}

export function postedWithin(
  postedAt: string | null,
  datePosted: DatePosted,
  now: string
): boolean {
  const window = windowMs(datePosted)
  if (window === null) return true
  if (!postedAt) return true

  const posted = Date.parse(postedAt)
  const current = Date.parse(now)
  if (Number.isNaN(posted) || Number.isNaN(current)) return true

  return current - posted <= window
}

function compatibilityFor(location: JobLocation, plan: SearchPlan): ScopeCompatibility {
  return matchesScope(
    {
      scope: location.scope,
      workMode: location.workMode,
      countries: location.countryCodes,
      region: location.region ?? undefined,
      city: location.city ?? undefined,
      confidence: location.confidence,
      evidence: location.evidence ?? undefined,
      reason: 'stored posting location'
    },
    plan.location
  )
}

function postingCompatibility(
  posting: JobPosting,
  plan: SearchPlan
): { compatibility: ScopeCompatibility; location: JobLocation | null } {
  if (posting.locations.length === 0) {
    return { compatibility: 'unknown', location: null }
  }

  let fallback: JobLocation | null = null
  let sawUnknown = false

  for (const location of posting.locations) {
    const compatibility = compatibilityFor(location, plan)

    if (compatibility === 'compatible') {
      return { compatibility, location }
    }

    if (compatibility === 'unknown') {
      sawUnknown = true
      fallback ??= location
    }
  }

  return { compatibility: sawUnknown ? 'unknown' : 'incompatible', location: fallback }
}

function remoteCompatible(posting: JobPosting): boolean {
  if (posting.locations.length === 0) return true
  return posting.locations.some((location) => location.workMode !== 'onsite')
}

/**
 * Cheap, deterministic filters applied before any description is fetched.
 * Ordering is deliberate: title, then date, then location, then work mode.
 */
export function filterPostings(
  postings: readonly JobPosting[],
  plan: SearchPlan,
  now: string
): FilterResult {
  const kept: KeptPosting[] = []
  const rejected: RejectedPosting[] = []

  for (const posting of postings) {
    if (!titleMatches(posting.title, plan.titles, plan.titleMode)) {
      rejected.push({ posting, reason: 'title' })
      continue
    }

    if (!postedWithin(posting.postedAt, plan.datePosted, now)) {
      rejected.push({ posting, reason: 'date' })
      continue
    }

    const { compatibility, location } = postingCompatibility(posting, plan)
    if (compatibility === 'incompatible') {
      rejected.push({ posting, reason: 'location' })
      continue
    }

    if (plan.remoteOnly && !remoteCompatible(posting)) {
      rejected.push({ posting, reason: 'remote' })
      continue
    }

    kept.push({
      posting,
      compatibility,
      location,
      unverified: compatibility === 'unknown'
    })
  }

  kept.sort((left, right) => {
    if (left.compatibility !== right.compatibility) {
      return left.compatibility === 'compatible' ? -1 : 1
    }
    return (right.posting.postedAt ?? '').localeCompare(left.posting.postedAt ?? '')
  })

  return { kept, rejected }
}

export function normalizeJobUrl(raw: string): string {
  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    const path = url.pathname.replace(/\/+$/, '') || '/'

    const query = [...url.searchParams.entries()]
      .filter(([key]) => !/^(utm_|gh_src|source|ref|referrer|lever-source|trk|tracking)/i.test(key))
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('&')

    return `${host}${path}${query ? `?${query}` : ''}`.toLowerCase()
  } catch {
    return raw.trim().toLowerCase()
  }
}

function companyTitleKey(posting: JobPosting): string {
  const company = posting.company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const title = posting.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return `${company}|${title}`
}

/**
 * Deduplicates across sources and within one source. URL wins; a posting with
 * the same normalised company and title is also treated as a duplicate.
 */
export function dedupePostings(postings: readonly JobPosting[]): {
  kept: JobPosting[]
  duplicates: number
} {
  const urls = new Set<string>()
  const companyTitles = new Set<string>()
  const kept: JobPosting[] = []

  for (const posting of postings) {
    const url = normalizeJobUrl(posting.url)
    const key = companyTitleKey(posting)

    if (urls.has(url) || companyTitles.has(key)) continue

    urls.add(url)
    companyTitles.add(key)
    kept.push(posting)
  }

  return { kept, duplicates: postings.length - kept.length }
}
