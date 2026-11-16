import { z } from 'zod'
import { isoDateTime, uuid } from './common'

export const profileLink = z.object({
  label: z.string().min(1),
  url: z.url()
})
export type ProfileLink = z.infer<typeof profileLink>

export const workPreferences = z.object({
  remoteOnly: z.boolean().default(true),
  timezone: z.string().nullable().default(null),
  seniority: z
    .enum(['intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'director', 'any'])
    .default('any'),
  /**
   * Hard requirements used by the screening pre-filter. A posting that
   * mentions none of these skills is rejected before an analyst sees it.
   */
  mustHaveSkills: z.array(z.string().trim().min(1).max(60)).max(50).default([])
})
export type WorkPreferences = z.infer<typeof workPreferences>

export const profile = z.object({
  id: z.literal('me'),
  fullName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  headline: z.string().nullable(),
  summary: z.string().nullable(),
  city: z.string().nullable(),
  countryCode: z.string().length(2).nullable(),
  links: z.array(profileLink),
  workPreferences,
  updatedAt: isoDateTime
})
export type Profile = z.infer<typeof profile>

export const profileDraft = profile.omit({ id: true, updatedAt: true })
export type ProfileDraft = z.input<typeof profileDraft>

export const resumeBlockKind = z.enum([
  'summary',
  'role',
  'bullet',
  'skill',
  'education',
  'certification'
])
export type ResumeBlockKind = z.infer<typeof resumeBlockKind>

export const resumeBlock = z.object({
  id: uuid,
  variantId: uuid,
  kind: resumeBlockKind,
  ordinal: z.number().int().nonnegative(),
  text: z.string().min(1),
  meta: z.record(z.string(), z.unknown())
})
export type ResumeBlock = z.infer<typeof resumeBlock>

export const resumeSourceFormat = z.enum(['pdf', 'docx', 'manual', 'generated'])
export type ResumeSourceFormat = z.infer<typeof resumeSourceFormat>

export const resumeVariant = z.object({
  id: uuid,
  name: z.string().min(1),
  sourceFormat: resumeSourceFormat,
  sourcePath: z.string().nullable(),
  isDefault: z.boolean(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime
})
export type ResumeVariant = z.infer<typeof resumeVariant>

export const resumeEvidence = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  line: z.number().int().nonnegative()
})
export type ResumeEvidence = z.infer<typeof resumeEvidence>

export const resumeContact = z.object({
  name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  countryCode: z.string().length(2).nullable(),
  links: z.array(profileLink)
})
export type ResumeContact = z.infer<typeof resumeContact>

export const resumeDraftBlock = z.object({
  id: uuid,
  kind: resumeBlockKind,
  ordinal: z.number().int().nonnegative(),
  text: z.string().min(1).max(4000),
  meta: z.record(z.string(), z.unknown())
})
export type ResumeDraftBlock = z.infer<typeof resumeDraftBlock>

/** A parsed resume that has not been committed to the database yet. */
export const resumeDraft = z.object({
  text: z.string().max(2_000_000),
  contact: resumeContact,
  blocks: z.array(resumeDraftBlock).max(2000),
  warnings: z.array(z.string()).max(20)
})
export type ResumeDraft = z.infer<typeof resumeDraft>

export const resumePreview = resumeDraft.extend({
  fileName: z.string().min(1).max(255),
  sourcePath: z.string().min(1),
  sourceFormat: z.enum(['pdf', 'docx'])
})
export type ResumePreview = z.infer<typeof resumePreview>
