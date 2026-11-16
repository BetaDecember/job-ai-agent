import type { LocationScope, SearchPlan, SourceId } from '@job-ai/core'
import type { Draft } from './types'

export const SOURCES: { id: SourceId; label: string; note: string }[] = [
  { id: 'remoteok', label: 'Remote OK', note: 'Global remote board' },
  { id: 'remotive', label: 'Remotive', note: 'Global remote board' },
  { id: 'arbeitnow', label: 'Arbeitnow', note: 'Global, Europe-heavy' },
  { id: 'himalayas', label: 'Himalayas', note: 'Global remote board' },
  { id: 'adzuna', label: 'Adzuna', note: 'Needs app id + key' },
  { id: 'greenhouse', label: 'Greenhouse', note: 'Company board — add a slug' },
  { id: 'lever', label: 'Lever', note: 'Company board — add a slug' },
  { id: 'ashby', label: 'Ashby', note: 'Company board — add a slug' },
  { id: 'workable', label: 'Workable', note: 'Company board — add a slug' }
]

export const BOARD_SOURCES: SourceId[] = ['greenhouse', 'lever', 'ashby', 'workable']

export const BOARD_PLACEHOLDERS: Partial<Record<SourceId, string>> = {
  greenhouse: 'gitlab, adyen',
  lever: 'leverdemo',
  ashby: 'ramp',
  workable: 'acme'
}

export function sourceLabel(id: SourceId): string {
  return SOURCES.find((source) => source.id === id)?.label ?? id
}

const DEFAULT_SOURCES: SourceId[] = ['remoteok', 'remotive', 'arbeitnow', 'himalayas']

export const blankDraft: Draft = {
  name: '',
  titlesText: '',
  titleMode: 'any',
  datePosted: '30d',
  locationKind: 'remote_anywhere',
  countryCode: 'US',
  continent: 'EU',
  city: '',
  cityCountry: '',
  freeform: '',
  sources: DEFAULT_SOURCES,
  maxPerSource: '200',
  remoteOnly: true
}

export function draftFromPlan(name: string, plan: SearchPlan): Draft {
  const location = plan.location
  return {
    ...blankDraft,
    name,
    titlesText: plan.titles.join('\n'),
    titleMode: plan.titleMode,
    datePosted: plan.datePosted,
    locationKind: location.kind,
    countryCode: location.kind === 'country' ? location.countryCode : blankDraft.countryCode,
    continent: location.kind === 'continent' ? location.continent : blankDraft.continent,
    city: location.kind === 'city' ? location.city : '',
    cityCountry: location.kind === 'city' ? (location.countryCode ?? '') : '',
    freeform: location.kind === 'freeform' ? location.text : '',
    sources: plan.sources,
    maxPerSource: String(plan.maxPerSource),
    remoteOnly: plan.remoteOnly
  }
}

export function titlesFrom(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]+/)
        .map((title) => title.trim())
        .filter(Boolean)
    )
  ].slice(0, 12)
}

export function locationFrom(draft: Draft): LocationScope | null {
  if (draft.locationKind === 'remote_anywhere') return { kind: 'remote_anywhere' }

  if (draft.locationKind === 'country') {
    const code = draft.countryCode.trim().toUpperCase()
    return /^[A-Z]{2}$/.test(code) ? { kind: 'country', countryCode: code } : null
  }

  if (draft.locationKind === 'continent') {
    return { kind: 'continent', continent: draft.continent }
  }

  if (draft.locationKind === 'city') {
    const city = draft.city.trim()
    if (!city) return null
    const countryCode = draft.cityCountry.trim().toUpperCase()
    return /^[A-Z]{2}$/.test(countryCode)
      ? { kind: 'city', city, countryCode }
      : { kind: 'city', city }
  }

  const text = draft.freeform.trim()
  return text ? { kind: 'freeform', text } : null
}
