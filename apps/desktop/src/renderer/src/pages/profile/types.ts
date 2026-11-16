import type { Profile, ResumeVariant } from '@job-ai/core'

export type VariantSummary = {
  id: string
  name: string
  sourceFormat: ResumeVariant['sourceFormat']
  blockCount: number
  isDefault: boolean
  createdAt: string
}

export type Seniority = Profile['workPreferences']['seniority']

export interface FormState {
  fullName: string
  email: string
  phone: string
  headline: string
  summary: string
  city: string
  countryCode: string
  links: { label: string; url: string }[]
  remoteOnly: boolean
  timezone: string
  seniority: Seniority
  mustHaveSkills: string
}

export type UpdateForm = <K extends keyof FormState>(key: K, value: FormState[K]) => void
