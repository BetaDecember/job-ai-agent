import { z } from 'zod'
import { countryCode, type Continent } from './common'

/**
 * How a location was expressed in a search plan, as chosen by the user.
 */
export const locationScope = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('remote_anywhere') }),
  z.object({ kind: z.literal('country'), countryCode }),
  z.object({
    kind: z.literal('continent'),
    continent: z.enum(['AF', 'AN', 'AS', 'EU', 'NA', 'OC', 'SA'])
  }),
  z.object({
    kind: z.literal('city'),
    city: z.string().min(1),
    countryCode: countryCode.optional()
  }),
  z.object({ kind: z.literal('freeform'), text: z.string().min(1) })
])
export type LocationScope = z.infer<typeof locationScope>

/**
 * What a job posting actually says about where it can be done.
 *
 * `unknown` is a first-class outcome. A posting whose remote eligibility cannot
 * be determined is never silently promoted to `anywhere`.
 */
export const remoteScope = z.enum(['anywhere', 'country', 'region', 'city', 'unknown'])
export type RemoteScope = z.infer<typeof remoteScope>

export const workMode = z.enum(['remote', 'hybrid', 'onsite', 'unspecified'])
export type WorkMode = z.infer<typeof workMode>

export interface ParsedLocation {
  scope: RemoteScope
  workMode: WorkMode
  /** ISO-3166 alpha-2 codes the posting is restricted to. Empty means unrestricted or unknown. */
  countries: string[]
  /** Named macro-region when the posting restricts by region rather than country. */
  region?: string
  city?: string
  /** 0–1. Low confidence is surfaced as "eligibility unverified". */
  confidence: number
  /** The exact substring that drove the verdict, for display beside the parse. */
  evidence?: string
  /** Machine-readable explanation of the verdict. */
  reason: string
}

export type ScopeCompatibility = 'compatible' | 'incompatible' | 'unknown'

const CONTINENT_MEMBERS: Readonly<Record<Continent, string>> = {
  AF: 'DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
  AS: 'AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE',
  EU: 'AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA',
  NA: 'AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US',
  SA: 'AR BO BR CL CO EC GY PY PE SR UY VE',
  OC: 'AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU',
  AN: 'AQ BV GS HM TF'
}

const CONTINENT_OF: Readonly<Record<string, Continent>> = (() => {
  const map: Record<string, Continent> = {}
  for (const [continent, members] of Object.entries(CONTINENT_MEMBERS)) {
    for (const code of members.split(' ')) {
      map[code] = continent as Continent
    }
  }
  return map
})()

/**
 * Multi-letter country names only. Two-letter codes are matched exclusively
 * inside parentheses, because `in`, `is`, `no`, `it`, `be` and `at` are ordinary
 * English words and would produce constant false positives.
 */
const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  'united states of america': 'US',
  'united states': 'US',
  'united kingdom': 'GB',
  'great britain': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  usa: 'US',
  uae: 'AE',
  uk: 'GB',
  ireland: 'IE',
  canada: 'CA',
  mexico: 'MX',
  brazil: 'BR',
  argentina: 'AR',
  chile: 'CL',
  colombia: 'CO',
  peru: 'PE',
  uruguay: 'UY',
  germany: 'DE',
  deutschland: 'DE',
  france: 'FR',
  spain: 'ES',
  portugal: 'PT',
  italy: 'IT',
  netherlands: 'NL',
  holland: 'NL',
  belgium: 'BE',
  luxembourg: 'LU',
  austria: 'AT',
  switzerland: 'CH',
  sweden: 'SE',
  norway: 'NO',
  denmark: 'DK',
  finland: 'FI',
  iceland: 'IS',
  poland: 'PL',
  czechia: 'CZ',
  'czech republic': 'CZ',
  slovakia: 'SK',
  hungary: 'HU',
  romania: 'RO',
  bulgaria: 'BG',
  greece: 'GR',
  croatia: 'HR',
  slovenia: 'SI',
  serbia: 'RS',
  estonia: 'EE',
  latvia: 'LV',
  lithuania: 'LT',
  ukraine: 'UA',
  turkey: 'TR',
  israel: 'IL',
  india: 'IN',
  pakistan: 'PK',
  bangladesh: 'BD',
  singapore: 'SG',
  malaysia: 'MY',
  indonesia: 'ID',
  philippines: 'PH',
  vietnam: 'VN',
  thailand: 'TH',
  japan: 'JP',
  'south korea': 'KR',
  korea: 'KR',
  china: 'CN',
  'hong kong': 'HK',
  taiwan: 'TW',
  'united arab emirates': 'AE',
  'saudi arabia': 'SA',
  qatar: 'QA',
  australia: 'AU',
  'new zealand': 'NZ',
  'south africa': 'ZA',
  nigeria: 'NG',
  kenya: 'KE',
  egypt: 'EG',
  morocco: 'MA',
  'costa rica': 'CR',
  'puerto rico': 'PR'
}

const REGION_ALIASES: Readonly<Record<string, string>> = {
  emea: 'EMEA',
  'emea region': 'EMEA',
  apac: 'APAC',
  'asia pacific': 'APAC',
  'asia-pacific': 'APAC',
  latam: 'LATAM',
  'latin america': 'LATAM',
  'north america': 'NORTH_AMERICA',
  'south america': 'LATAM',
  'western europe': 'WESTERN_EUROPE',
  'eastern europe': 'EASTERN_EUROPE',
  'northern europe': 'NORTHERN_EUROPE',
  'southern europe': 'SOUTHERN_EUROPE',
  eu: 'EU',
  'european union': 'EU',
  nordics: 'NORDICS',
  balkans: 'BALKANS'
}

const REGION_CONTINENTS: Readonly<Record<string, readonly Continent[]>> = {
  EMEA: ['EU', 'AF', 'AS'],
  APAC: ['AS', 'OC'],
  LATAM: ['SA'],
  NORTH_AMERICA: ['NA'],
  EU: ['EU'],
  WESTERN_EUROPE: ['EU'],
  EASTERN_EUROPE: ['EU'],
  NORTHERN_EUROPE: ['EU'],
  SOUTHERN_EUROPE: ['EU'],
  NORDICS: ['EU'],
  BALKANS: ['EU']
}

const CONTINENT_NAMES: Readonly<Record<string, Continent>> = {
  europe: 'EU',
  asia: 'AS',
  africa: 'AF',
  'north america': 'NA',
  'south america': 'SA',
  oceania: 'OC',
  australasia: 'OC'
}

const ANYWHERE_PHRASES = [
  'work from anywhere',
  'any location',
  'all locations',
  'no location restriction',
  'fully distributed',
  'worldwide',
  'world wide',
  'anywhere in the world',
  'anywhere',
  'global'
]

const REMOTE_TOKENS = ['remote', 'telecommute', 'work from home', 'wfh', 'distributed']
const HYBRID_TOKENS = ['hybrid', 'partially remote', 'part remote']
const ONSITE_TOKENS = ['on-site', 'onsite', 'in office', 'in-office', 'on site']

const RESTRICTION_TOKENS = [
  'only',
  'must be based',
  'must reside',
  'must live',
  'eligible to work',
  'authorized to work',
  'authorised to work',
  'residents of',
  'citizens of',
  'located in',
  'based in',
  'right to work'
]

function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function findTerm(haystack: string, term: string): { index: number; text: string } | null {
  const pattern = new RegExp(`(^|[^a-z0-9])(${escapeRegExp(term)})(?=[^a-z0-9]|$)`, 'i')
  const match = pattern.exec(haystack)
  if (!match) return null
  const offset = match.index + (match[1]?.length ?? 0)
  return { index: offset, text: haystack.slice(offset, offset + term.length) }
}

function findAny(haystack: string, terms: readonly string[]) {
  let best: { term: string; index: number; text: string } | null = null
  for (const term of terms) {
    const hit = findTerm(haystack, term)
    if (!hit) continue
    if (!best || hit.index < best.index) best = { term, ...hit }
  }
  return best
}

function findLongest(haystack: string, candidates: readonly string[]) {
  const ordered = [...candidates].sort((a, b) => b.length - a.length)
  for (const candidate of ordered) {
    const hit = findTerm(haystack, candidate)
    if (hit) return { term: candidate, ...hit }
  }
  return null
}

function matchCountryNames(haystack: string) {
  const hits: { code: string; index: number; text: string }[] = []
  const names = Object.keys(COUNTRY_NAMES).sort((a, b) => b.length - a.length)
  for (const name of names) {
    const code = COUNTRY_NAMES[name]
    if (!code) continue
    const hit = findTerm(haystack, name)
    if (!hit) continue
    const overlaps = hits.some(
      (existing) =>
        existing.code === code ||
        (hit.index < existing.index + existing.text.length &&
          existing.index < hit.index + hit.text.length)
    )
    if (!overlaps) hits.push({ code, index: hit.index, text: hit.text })
  }
  return hits.sort((a, b) => a.index - b.index)
}

/** A handful of codes that appear in postings but are not ISO-3166 values. */
const CODE_ALIASES: Readonly<Record<string, string>> = { UK: 'GB' }

function resolveCode(token: string): string | null {
  const upper = token.toUpperCase()
  const aliased = CODE_ALIASES[upper] ?? upper
  return CONTINENT_OF[aliased] ? aliased : null
}

/**
 * Two-letter codes are only trusted inside parentheses, e.g. "Remote (US)" or
 * "Remote (Canada, US)". The group is parsed token by token so a mixed list of
 * names and codes is read correctly.
 */
function matchParenthesizedCodes(haystack: string) {
  const hits: { code: string; index: number }[] = []
  const pattern = /[([{]([^)\]}]+)[)\]}]/g
  for (const match of haystack.matchAll(pattern)) {
    const group = match[1]
    if (!group) continue
    for (const token of group.split(/[,/|]/)) {
      const trimmed = token.trim()
      if (!/^[a-z]{2}$/.test(trimmed)) continue
      const code = resolveCode(trimmed)
      if (code) hits.push({ code, index: match.index ?? 0 })
    }
  }
  return hits
}

/**
 * A bare two-letter code is only trusted when it is immediately qualified, as in
 * "US only" or "UK based". This excludes the ordinary words that happen to be
 * country codes.
 */
function matchQualifiedCodes(haystack: string) {
  const hits: { code: string; index: number }[] = []
  const pattern = /\b([a-z]{2})\s+(only|based)\b/gi
  for (const match of haystack.matchAll(pattern)) {
    const token = match[1]
    if (!token) continue
    const code = resolveCode(token)
    if (code) hits.push({ code, index: match.index ?? 0 })
  }
  return hits
}

function continentOf(code: string): Continent | undefined {
  return CONTINENT_OF[code]
}

/**
 * Reads a free-text location string from any job source and decides what the
 * posting actually permits.
 *
 * The rule that matters: absence of a restriction is not evidence of global
 * eligibility. Bare "Remote" resolves to anywhere because that is how boards
 * use it, but any region, continent or country mention narrows the result, and
 * a string with no location signal at all resolves to `unknown`.
 */
export function parseLocation(raw: string | null | undefined): ParsedLocation {
  const text = normalize(raw ?? '')

  if (!text) {
    return {
      scope: 'unknown',
      workMode: 'unspecified',
      countries: [],
      confidence: 0,
      reason: 'no location information'
    }
  }

  const restricted = findAny(text, RESTRICTION_TOKENS) !== null
  const hybridHit = findAny(text, HYBRID_TOKENS)
  const onsiteHit = findAny(text, ONSITE_TOKENS)
  const remoteHit = findAny(text, REMOTE_TOKENS)
  const anywhereHit = findAny(text, ANYWHERE_PHRASES)
  const regionHit = findLongest(text, Object.keys(REGION_ALIASES))
  const continentHit = findLongest(text, Object.keys(CONTINENT_NAMES))
  const nameHits = matchCountryNames(text)
  const parenHits = matchParenthesizedCodes(text)
  const qualifiedHits = matchQualifiedCodes(text)

  const countryCodes = [
    ...new Set([
      ...nameHits.map((h) => h.code),
      ...parenHits.map((h) => h.code),
      ...qualifiedHits.map((h) => h.code)
    ])
  ]
  const isRemote = remoteHit !== null
  const workMode: WorkMode = hybridHit
    ? 'hybrid'
    : isRemote
      ? 'remote'
      : onsiteHit
        ? 'onsite'
        : 'unspecified'

  if (anywhereHit) {
    return {
      scope: 'anywhere',
      workMode: workMode === 'unspecified' ? 'remote' : workMode,
      countries: [],
      confidence: restricted ? 0.8 : 0.95,
      evidence: anywhereHit.text,
      reason: 'posting explicitly allows any location'
    }
  }

  if (countryCodes.length > 0) {
    return {
      scope: 'country',
      workMode: workMode === 'unspecified' ? (isRemote ? 'remote' : 'onsite') : workMode,
      countries: countryCodes,
      confidence: restricted ? 0.95 : isRemote ? 0.88 : 0.72,
      evidence: [...nameHits.map((h) => h.text), ...parenHits.map((h) => h.code)].join(', '),
      reason:
        countryCodes.length === 1
          ? 'posting names a single country'
          : 'posting names a set of countries'
    }
  }

  if (regionHit) {
    return {
      scope: 'region',
      workMode: workMode === 'unspecified' ? 'remote' : workMode,
      countries: [],
      region: REGION_ALIASES[regionHit.term],
      confidence: isRemote ? 0.85 : 0.68,
      evidence: regionHit.text,
      reason: 'posting is restricted to a named region'
    }
  }

  if (continentHit) {
    return {
      scope: 'region',
      workMode: workMode === 'unspecified' ? 'remote' : workMode,
      countries: [],
      region: CONTINENT_NAMES[continentHit.term] ?? 'UNKNOWN',
      confidence: isRemote ? 0.78 : 0.6,
      evidence: continentHit.text,
      reason: 'posting is restricted to a continent'
    }
  }

  if (isRemote) {
    return {
      scope: 'anywhere',
      workMode: workMode === 'hybrid' ? 'hybrid' : 'remote',
      countries: [],
      confidence: 0.6,
      evidence: remoteHit?.text,
      reason: 'posting says remote without naming a restriction'
    }
  }

  return {
    scope: 'city',
    workMode: workMode === 'unspecified' ? 'onsite' : workMode,
    countries: [],
    city: text,
    confidence: 0.4,
    reason: 'posting names a place but not remote eligibility'
  }
}

function regionCoversContinent(region: string, wanted: Continent): boolean {
  return REGION_CONTINENTS[region]?.includes(wanted) ?? false
}

/**
 * Decides whether an already-parsed posting location is acceptable for a
 * requested scope. `unknown` is not a rejection — it is a caveat the caller must
 * surface, and it ranks below confirmed matches.
 */
export function matchesScope(parsed: ParsedLocation, scope: LocationScope): ScopeCompatibility {
  if (scope.kind === 'remote_anywhere') {
    if (parsed.scope === 'anywhere') return parsed.confidence >= 0.5 ? 'compatible' : 'unknown'
    if (parsed.scope === 'unknown') return 'unknown'
    return 'incompatible'
  }

  if (scope.kind === 'country') {
    if (parsed.scope === 'anywhere') return 'compatible'
    if (parsed.countries.length > 0) {
      return parsed.countries.includes(scope.countryCode) ? 'compatible' : 'incompatible'
    }
    return 'unknown'
  }

  if (scope.kind === 'continent') {
    if (parsed.scope === 'anywhere') return 'compatible'
    if (parsed.countries.length > 0) {
      return parsed.countries.some((code) => continentOf(code) === scope.continent)
        ? 'compatible'
        : 'incompatible'
    }
    if (parsed.region) {
      return regionCoversContinent(parsed.region, scope.continent) ? 'compatible' : 'incompatible'
    }
    return 'unknown'
  }

  if (scope.kind === 'city') {
    if (parsed.scope === 'unknown') return 'unknown'
    if (parsed.scope === 'anywhere') return 'compatible'
    const city = normalize(scope.city)
    const evidence = normalize(parsed.evidence ?? parsed.city ?? '')
    if (city && evidence.includes(city)) return 'compatible'
    if (parsed.countries.length > 0 && scope.countryCode) {
      return parsed.countries.includes(scope.countryCode) ? 'compatible' : 'incompatible'
    }
    return 'unknown'
  }

  return 'unknown'
}

export function countriesInContinent(continent: Continent): string[] {
  return CONTINENT_MEMBERS[continent].split(' ')
}

export const ALL_COUNTRY_CODES: readonly string[] = [
  ...new Set(Object.values(CONTINENT_MEMBERS).flatMap((members) => members.split(' ')))
].sort()

export function continentOfCountry(code: string): Continent | undefined {
  return continentOf(code.toUpperCase())
}
