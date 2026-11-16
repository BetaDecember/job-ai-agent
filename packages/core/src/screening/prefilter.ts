import type { JobPosting } from '../domain/job'
import type { Profile } from '../domain/profile'
import type { PrefilterReason } from '../domain/screening'

export type SeniorityBand =
  'intern' | 'junior' | 'mid' | 'senior' | 'staff' | 'principal' | 'director'

const SENIORITY_ORDER: Readonly<Record<SeniorityBand, number>> = {
  intern: 0,
  junior: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  principal: 5,
  director: 6
}

/**
 * Seniority is only inferred from the posting title. A title with no explicit
 * level is "unknown" and always passes: most postings say "Backend Engineer",
 * and guessing a level from a bare title would silently drop good jobs.
 */
export function inferSeniority(title: string): SeniorityBand | null {
  const value = ` ${title.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `

  if (/\bchief\b|\bdirector\b|\bvp\b|\bvice president\b|\bhead of\b/.test(value)) {
    return 'director'
  }
  if (/\bprincipal\b|\bdistinguished\b|\bfellow\b/.test(value)) return 'principal'
  if (/\bstaff\b|\blead\b|\bleader\b|\bmanager\b/.test(value)) return 'staff'
  if (/\bintern\b|\binternship\b/.test(value)) return 'intern'
  if (/\bjunior\b|\bjr\b|\bentry level\b|\bgraduate\b|\bassociate\b/.test(value)) {
    return 'junior'
  }
  if (/\bsenior\b|\bsr\b/.test(value)) return 'senior'
  if (/\bmid level\b|\bintermediate\b/.test(value)) return 'mid'
  return null
}

function seniorityLabel(band: SeniorityBand): string {
  return band === 'mid' ? 'mid-level' : band
}

/** Normalises skill-like text without destroying C++, C# or Node.js. */
export function normalizeSkillText(value: string): string {
  const cleaned = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    // A period only belongs inside a skill name such as Node.js, never at the
    // end of a sentence that happens to contain a skill.
    .map((token) => token.replace(/^\.+|\.+$/g, ''))
    .filter((token) => token.length > 0)
    .join(' ')

  return ` ${cleaned} `
}

export function mentionsSkill(text: string, skill: string): boolean {
  const needle = normalizeSkillText(skill)
  if (needle.trim().length === 0) return false
  return normalizeSkillText(text).includes(needle)
}

function seniorityAllows(profile: Profile, title: string): { ok: boolean; detail: string | null } {
  const target = profile.workPreferences.seniority
  if (target === 'any') return { ok: true, detail: null }

  const job = inferSeniority(title)
  if (!job) return { ok: true, detail: null }

  const distance = Math.abs(SENIORITY_ORDER[target] - SENIORITY_ORDER[job])
  if (distance <= 1) return { ok: true, detail: null }

  return {
    ok: false,
    detail: `posting reads as ${seniorityLabel(job)}, your target is ${seniorityLabel(target)}`
  }
}

function skillsAllow(
  profile: Profile,
  posting: JobPosting
): { ok: boolean; detail: string | null } {
  const required = profile.workPreferences.mustHaveSkills
  if (required.length === 0) return { ok: true, detail: null }

  const text = `${posting.title}\n${posting.descriptionText ?? ''}`
  const matched = required.filter((skill) => mentionsSkill(text, skill))
  if (matched.length > 0) return { ok: true, detail: null }

  return {
    ok: false,
    detail: `posting mentions none of your must-have skills (${required.join(', ')})`
  }
}

const ZONE_OFFSETS: Readonly<Record<string, number>> = {
  utc: 0,
  gmt: 0,
  cet: 1,
  cest: 2,
  eet: 2,
  eest: 3,
  bst: 1,
  ist: 5.5,
  est: -5,
  edt: -4,
  cst: -6,
  cdt: -5,
  mst: -7,
  mdt: -6,
  pst: -8,
  pdt: -7,
  akst: -9,
  akdt: -8,
  hst: -10,
  jst: 9,
  kst: 9,
  sgt: 8,
  hkt: 8,
  aest: 10,
  aedt: 11,
  acst: 9.5,
  acdt: 10.5,
  awst: 8,
  nzst: 12,
  nzdt: 13,
  brt: -3,
  art: -3
}

const ZONE_PATTERN = new RegExp(
  `\\b(${Object.keys(ZONE_OFFSETS)
    .sort((a, b) => b.length - a.length)
    .join('|')})\\b(?:\\s*([+-])(\\d{1,2})(?::?(\\d{2}))?)?`,
  'g'
)

const REFERENCE_DATE = new Date('2026-01-15T12:00:00.000Z')

function parseOffsetNumber(sign: string, hours: string, minutes?: string): number | null {
  const hour = Number(hours)
  const minute = Number(minutes ?? '0')
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 14 || minute > 59) {
    return null
  }
  return (sign === '-' ? -1 : 1) * (hour + minute / 60)
}

function zoneOffset(name: string): number | null {
  return name in ZONE_OFFSETS ? (ZONE_OFFSETS[name] ?? null) : null
}

/** IANA names resolve at one fixed winter instant so results never vary by day. */
function ianaOffset(name: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: name,
      timeZoneName: 'longOffset'
    }).formatToParts(REFERENCE_DATE)
    const label = parts.find((part) => part.type === 'timeZoneName')?.value ?? ''
    const match = /^GMT(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/.exec(label)
    if (!match) return null
    if (!match[1]) return 0
    return parseOffsetNumber(match[1], match[2] ?? '0', match[3])
  } catch {
    return null
  }
}

function profileOffset(value: string | null): number | null {
  if (!value) return null

  const raw = value.trim()
  if (raw.length === 0) return null

  const explicit = /^(?:utc|gmt)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(raw)
  if (explicit) return parseOffsetNumber(explicit[1] ?? '+', explicit[2] ?? '0', explicit[3])

  const numeric = /^([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(raw)
  if (numeric) return parseOffsetNumber(numeric[1] ?? '+', numeric[2] ?? '0', numeric[3])

  const abbreviation = zoneOffset(raw.toLowerCase())
  if (abbreviation !== null) return abbreviation

  return ianaOffset(raw)
}

function jobOffsets(text: string): number[] {
  const offsets = new Set<number>()

  for (const match of text.toLowerCase().matchAll(ZONE_PATTERN)) {
    const name = match[1] ?? ''
    const base = zoneOffset(name)
    if (base === null) continue
    if (match[2]) {
      const explicit = parseOffsetNumber(match[2], match[3] ?? '0', match[4])
      if (explicit !== null) offsets.add(explicit)
    } else {
      offsets.add(base)
    }
  }

  for (const match of text.matchAll(/\b([A-Za-z]+(?:[/_-][A-Za-z_+-]+)+)\b/g)) {
    const offset = ianaOffset(match[1] ?? '')
    if (offset !== null) offsets.add(offset)
  }

  const lowered = text.toLowerCase()
  if (/\b(us|u\.s\.)\s+(time zones?|hours)\b/.test(lowered)) {
    for (const offset of [-8, -7, -6, -5]) offsets.add(offset)
  }
  if (/\b(eu|european)\s+(time zones?|hours)\b/.test(lowered)) offsets.add(1)
  if (/\b(uk|london)\s+hours\b/.test(lowered)) offsets.add(0)
  if (/\bindia\s+hours\b/.test(lowered)) offsets.add(5.5)
  if (/\b(australia|sydney)\s+hours\b/.test(lowered)) offsets.add(10)

  return [...offsets]
}

function timezoneAllows(
  profile: Profile,
  posting: JobPosting
): { ok: boolean; detail: string | null } {
  const offset = profileOffset(profile.workPreferences.timezone)
  if (offset === null) return { ok: true, detail: null }

  const text = [
    posting.descriptionText ?? '',
    ...posting.locations.flatMap((location) => [location.raw, location.region ?? ''])
  ].join('\n')
  const candidates = jobOffsets(text)
  if (candidates.length === 0) return { ok: true, detail: null }

  let best = -1
  for (const candidate of candidates) {
    let distance = Math.abs(offset - candidate)
    if (distance > 12) distance = 24 - distance
    best = Math.max(best, 8 - distance)
  }

  if (best >= 2) return { ok: true, detail: null }

  return {
    ok: false,
    detail: `working hours overlap by about ${Math.max(0, Math.round(best))}h`
  }
}

export interface PrefilterDecision {
  passed: boolean
  reason: PrefilterReason | null
  detail: string | null
}

/**
 * Deterministic hard-requirement gate. Only checks documented constraints and
 * never guesses: an unknown timezone or seniority passes through to scoring.
 */
export function prefilterPosting(profile: Profile, posting: JobPosting): PrefilterDecision {
  const seniority = seniorityAllows(profile, posting.title)
  if (!seniority.ok) {
    return { passed: false, reason: 'seniority', detail: seniority.detail }
  }

  const skills = skillsAllow(profile, posting)
  if (!skills.ok) {
    return { passed: false, reason: 'skills', detail: skills.detail }
  }

  const timezone = timezoneAllows(profile, posting)
  if (!timezone.ok) {
    return { passed: false, reason: 'timezone', detail: timezone.detail }
  }

  return { passed: true, reason: null, detail: null }
}
