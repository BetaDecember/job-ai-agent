import type { ApplicationAnswer, Profile } from '@job-ai/core'
import type { MappingSource } from './types'

function countryName(code: string | null): string | null {
  if (!code) return null
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? null
  } catch {
    return null
  }
}

function push(
  sources: MappingSource[],
  kind: MappingSource['kind'],
  key: string,
  label: string,
  value: string | null,
  alternates: string[] = [],
  tags: string[] = []
): void {
  if (!value || value.trim() === '') return
  sources.push({ key, kind, label, value: value.trim(), alternates, tags })
}

export function profileSources(profile: Profile): MappingSource[] {
  const sources: MappingSource[] = []
  const name = profile.fullName?.trim() ?? ''
  const parts = name.split(/\s+/).filter(Boolean)
  const country = countryName(profile.countryCode)
  const location = [profile.city, country].filter(Boolean).join(', ')

  push(sources, 'profile', 'profile.fullName', 'Profile · full name', name)
  if (parts.length > 1) {
    push(sources, 'profile', 'profile.firstName', 'Profile · first name', parts[0] ?? null)
    push(sources, 'profile', 'profile.lastName', 'Profile · last name', parts.slice(1).join(' '))
  }
  push(sources, 'profile', 'profile.email', 'Profile · email', profile.email)
  push(sources, 'profile', 'profile.phone', 'Profile · phone', profile.phone)
  push(sources, 'profile', 'profile.city', 'Profile · city', profile.city)
  push(
    sources,
    'profile',
    'profile.country',
    'Profile · country',
    country,
    profile.countryCode ? [profile.countryCode] : []
  )
  push(sources, 'profile', 'profile.countryCode', 'Profile · country code', profile.countryCode)
  push(
    sources,
    'profile',
    'profile.location',
    'Profile · location',
    location || null,
    [profile.city ?? '', country ?? '', profile.countryCode ?? ''].filter(Boolean)
  )
  push(sources, 'profile', 'profile.headline', 'Profile · headline', profile.headline)
  push(sources, 'profile', 'profile.summary', 'Profile · summary', profile.summary)

  for (const [index, link] of profile.links.entries()) {
    push(
      sources,
      'profile',
      `profile.link.${index}`,
      `Profile · ${link.label}`,
      link.url,
      [],
      [link.label.toLowerCase()]
    )
  }

  return sources
}

export function answerSources(answers: readonly ApplicationAnswer[]): MappingSource[] {
  return answers.map((answer) => ({
    key: `answer.${answer.id}`,
    kind: 'answer',
    label: `Answer bank · ${answer.question}`,
    value: answer.answer,
    alternates: [],
    tags: answer.tags.map((tag) => tag.toLowerCase())
  }))
}

export function generatedSources(now: Date): MappingSource[] {
  return [
    {
      key: 'generated.today',
      kind: 'generated',
      label: 'Generated · application date',
      value: now.toISOString().slice(0, 10),
      alternates: [],
      tags: ['date']
    }
  ]
}

export function buildMappingSources(
  profile: Profile,
  answers: readonly ApplicationAnswer[],
  now: Date
): MappingSource[] {
  return [...profileSources(profile), ...answerSources(answers), ...generatedSources(now)]
}
