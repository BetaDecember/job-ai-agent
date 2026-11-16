import type { Profile } from '@job-ai/core'
import type { FormState } from './types'

export const blankForm: FormState = {
  fullName: '',
  email: '',
  phone: '',
  headline: '',
  summary: '',
  city: '',
  countryCode: '',
  links: [],
  remoteOnly: true,
  timezone: '',
  seniority: 'any',
  mustHaveSkills: ''
}

export function toForm(profile: Profile | null): FormState {
  if (!profile) return blankForm

  return {
    fullName: profile.fullName ?? '',
    email: profile.email ?? '',
    phone: profile.phone ?? '',
    headline: profile.headline ?? '',
    summary: profile.summary ?? '',
    city: profile.city ?? '',
    countryCode: profile.countryCode ?? '',
    links: profile.links.map((link) => ({ ...link })),
    remoteOnly: profile.workPreferences.remoteOnly,
    timezone: profile.workPreferences.timezone ?? '',
    seniority: profile.workPreferences.seniority,
    mustHaveSkills: profile.workPreferences.mustHaveSkills.join(', ')
  }
}

export function nullable(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function errorText(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
