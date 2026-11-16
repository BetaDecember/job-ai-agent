import { randomUUID } from 'node:crypto'
import {
  parseLocation,
  type EmploymentType,
  type JobLocation,
  type JobPosting,
  type Salary,
  type SalaryPeriod,
  type SourceId,
  type WorkMode
} from '@job-ai/core'

export type Raw = Record<string, unknown>

export function rawRecord(value: unknown): Raw | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Raw)
    : null
}

export function rawArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function str(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

export function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function bool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

export function strList(value: unknown): string[] {
  return rawArray(value)
    .map((entry) => str(entry))
    .filter((entry): entry is string => entry !== null)
}

export const emptySalary: Salary = { min: null, max: null, currency: null, period: null }

export function salaryFromValues(
  min: number | null | undefined,
  max: number | null | undefined,
  currency: string | null = null,
  period: SalaryPeriod | null = null
): Salary {
  const lo = typeof min === 'number' && Number.isFinite(min) && min > 0 ? Math.round(min) : null
  const hi = typeof max === 'number' && Number.isFinite(max) && max > 0 ? Math.round(max) : null
  if (lo === null && hi === null) return { ...emptySalary, currency, period }
  return { min: lo, max: hi, currency, period }
}

const SYMBOL_CURRENCY: Readonly<Record<string, string>> = {
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY'
}

export function currencyFrom(value: unknown): string | null {
  const text = str(value)
  if (!text) return null
  const upper = text.toUpperCase()
  if (/^[A-Z]{3}$/.test(upper)) return upper
  return SYMBOL_CURRENCY[text] ?? null
}

const PERIODS: Readonly<Record<string, SalaryPeriod>> = {
  annual: 'year',
  annually: 'year',
  yearly: 'year',
  year: 'year',
  'per-year-salary': 'year',
  monthly: 'month',
  month: 'month',
  'per-month-salary': 'month',
  daily: 'day',
  day: 'day',
  'per-day-salary': 'day',
  hourly: 'hour',
  hour: 'hour',
  'per-hour-salary': 'hour'
}

export function periodFrom(value: unknown): SalaryPeriod | null {
  const text = str(value)?.toLowerCase()
  return text ? (PERIODS[text] ?? null) : null
}

const SALARY_PERIOD_PATTERNS: readonly [RegExp, SalaryPeriod][] = [
  [/per\s*(?:hour|hr)\b|\/hr\b|\/hour\b|hourly/i, 'hour'],
  [/per\s*day\b|\/day\b|daily/i, 'day'],
  [/per\s*month\b|\/mo\b|\/month\b|monthly/i, 'month'],
  [/per\s*(?:year|annum)\b|\/yr\b|\/year\b|annual|yearly/i, 'year']
]

function salaryPeriodFromText(text: string): SalaryPeriod | null {
  for (const [pattern, period] of SALARY_PERIOD_PATTERNS) {
    if (pattern.test(text)) return period
  }
  return null
}

/** Pulls the first two money amounts out of strings like "$170k - $200k". */
export function salaryFromText(value: unknown, fallbackCurrency: string | null = null): Salary {
  const text = str(value)
  if (!text) return { ...emptySalary, currency: fallbackCurrency }

  // A per-task or per-project rate is not a salary and must not be annualised.
  if (/\b(?:per|a)\s+(?:task|project|campaign|article)\b/i.test(text)) {
    return { ...emptySalary, currency: fallbackCurrency }
  }

  const pattern = /([$€£¥])?\s*(\d[\d,.]*)\s*(k|m)?/gi
  const amounts: { amount: number; currency: string | null }[] = []

  for (const match of text.matchAll(pattern)) {
    const symbol = match[1] ?? ''
    const raw = (match[2] ?? '').replace(/,/g, '')
    const multiplier = (match[3] ?? '').toLowerCase()
    const amount = Number.parseFloat(raw)
    if (!Number.isFinite(amount)) continue
    const scale = multiplier === 'k' ? 1_000 : multiplier === 'm' ? 1_000_000 : 1
    amounts.push({
      amount: Math.round(amount * scale),
      currency: SYMBOL_CURRENCY[symbol] ?? null
    })
  }

  const first = amounts[0]
  if (!first) return { ...emptySalary, currency: fallbackCurrency }
  const second = amounts[1] ?? first

  return {
    min: Math.min(first.amount, second.amount),
    max: Math.max(first.amount, second.amount),
    currency: first.currency ?? fallbackCurrency,
    period: salaryPeriodFromText(text) ?? 'year'
  }
}

export function employmentFrom(value: unknown): EmploymentType {
  const text = str(value)?.toLowerCase() ?? ''
  if (!text) return 'unspecified'
  if (text.includes('intern')) return 'internship'
  if (text.includes('part')) return 'part_time'
  if (text.includes('contract') || text.includes('freelance')) return 'contract'
  if (text.includes('temp')) return 'temporary'
  if (text.includes('full')) return 'full_time'
  return 'unspecified'
}

const WORK_MODES: Readonly<Record<string, WorkMode>> = {
  remote: 'remote',
  hybrid: 'hybrid',
  onsite: 'onsite',
  'on-site': 'onsite',
  office: 'onsite'
}

export function workModeFrom(value: unknown): WorkMode | undefined {
  const text = str(value)?.toLowerCase()
  return text ? WORK_MODES[text] : undefined
}

export function locationParts(...parts: (string | null | undefined)[]): string | null {
  const joined = parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(', ')
  return joined.length > 0 ? joined : null
}

/**
 * Converts raw source strings into parsed locations. Sources with an explicit
 * remote flag override the parse's work mode; scope stays derived from text.
 */
export function locationsFrom(
  raws: readonly (string | null | undefined)[],
  options: { workMode?: WorkMode } = {}
): JobLocation[] {
  const seen = new Set<string>()
  const result: JobLocation[] = []

  for (const value of raws) {
    const text = (value ?? '').trim()
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)

    const parsed = parseLocation(text)
    result.push({
      raw: text,
      scope: parsed.scope,
      workMode: options.workMode ?? parsed.workMode,
      countryCodes: parsed.countries,
      region: parsed.region ?? null,
      city: parsed.city ?? null,
      confidence: parsed.confidence,
      evidence: parsed.evidence ?? null,
      isPrimary: result.length === 0
    })
  }

  return result
}

export interface PostingInput {
  source: SourceId
  sourceJobId: string | null
  title: string | null
  company: string | null
  companySlug?: string | null
  url: string | null
  applyUrl?: string | null
  descriptionText?: string | null
  employmentType?: EmploymentType
  salary?: Salary
  postedAt?: string | null
  fetchedAt: string
  enrichedAt?: string | null
  locations?: JobLocation[]
}

export function makePosting(input: PostingInput): JobPosting {
  return {
    id: randomUUID(),
    source: input.source,
    sourceJobId: input.sourceJobId ?? input.url ?? 'unknown',
    title: input.title ?? 'Untitled role',
    company: input.company ?? 'Unknown company',
    companySlug: input.companySlug ?? null,
    url: input.url ?? 'https://localhost/unavailable',
    applyUrl: input.applyUrl ?? null,
    descriptionText: input.descriptionText ?? null,
    employmentType: input.employmentType ?? 'unspecified',
    salary: input.salary ?? emptySalary,
    postedAt: input.postedAt ?? null,
    fetchedAt: input.fetchedAt,
    enrichedAt: input.enrichedAt ?? null,
    locations: input.locations ?? []
  }
}

/** Board slugs double as company names when a source omits one. */
export function titleCaseSlug(slug: string): string {
  return slug
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function malformedWarning(skipped: number): string[] {
  return skipped > 0 ? [`${skipped} malformed posting${skipped === 1 ? '' : 's'} skipped.`] : []
}

export function salaryFromAmounts(
  min: number | null | undefined,
  max: number | null | undefined,
  currency: string | null = null,
  period: SalaryPeriod | null = null
): Salary {
  const parsed = salaryFromValues(min, max, currency, period)
  return parsed.min === null && parsed.max === null ? emptySalary : parsed
}
