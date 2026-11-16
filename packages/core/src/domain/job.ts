import { z } from 'zod'
import { isoDateTime, uuid } from './common'
import { remoteScope, workMode } from './location'
import { sourceId } from './search-plan'

export const employmentType = z.enum([
  'full_time',
  'part_time',
  'contract',
  'temporary',
  'internship',
  'unspecified'
])
export type EmploymentType = z.infer<typeof employmentType>

export const salaryPeriod = z.enum(['year', 'month', 'day', 'hour'])
export type SalaryPeriod = z.infer<typeof salaryPeriod>

export const salary = z.object({
  min: z.number().int().nonnegative().nullable(),
  max: z.number().int().nonnegative().nullable(),
  currency: z.string().length(3).nullable(),
  period: salaryPeriod.nullable()
})
export type Salary = z.infer<typeof salary>

export const jobLocation = z.object({
  raw: z.string(),
  scope: remoteScope,
  workMode,
  countryCodes: z.array(z.string().length(2)),
  region: z.string().nullable(),
  city: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  evidence: z.string().nullable(),
  isPrimary: z.boolean()
})
export type JobLocation = z.infer<typeof jobLocation>

export const jobPosting = z.object({
  id: uuid,
  source: sourceId,
  sourceJobId: z.string().min(1),
  title: z.string().min(1),
  company: z.string().min(1),
  companySlug: z.string().nullable(),
  url: z.url(),
  applyUrl: z.url().nullable(),
  descriptionText: z.string().nullable(),
  employmentType,
  salary,
  postedAt: isoDateTime.nullable(),
  fetchedAt: isoDateTime,
  enrichedAt: isoDateTime.nullable(),
  locations: z.array(jobLocation)
})
export type JobPosting = z.infer<typeof jobPosting>

export const matchVerdict = z.enum(['strong', 'possible', 'weak', 'rejected'])
export type MatchVerdict = z.infer<typeof matchVerdict>

export const matchScorer = z.enum(['model', 'heuristic'])
export type MatchScorer = z.infer<typeof matchScorer>

export const jobMatch = z.object({
  jobId: uuid,
  /** Results are only valid for the profile and default resume that produced them. */
  profileHash: z.string().min(1),
  score: z.number().int().min(0).max(100),
  verdict: matchVerdict,
  rationale: z.string().min(1),
  matchedSignals: z.array(z.string()),
  missingSignals: z.array(z.string()),
  model: z.string(),
  scorer: matchScorer,
  createdAt: isoDateTime
})
export type JobMatch = z.infer<typeof jobMatch>
