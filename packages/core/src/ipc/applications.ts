import { z } from 'zod'
import { uuid } from '../domain/common'
import type { jobPosting } from '../domain/job'
import { sourceId } from '../domain/search-plan'
import {
  applicationAnswer,
  applicationAnswerDraft,
  applicationAuditEvent,
  applicationField,
  applicationFieldCounts,
  applicationRecord,
  applicationSession
} from '../domain/application'

export const applicationJobSummary = z
  .object({
    id: uuid,
    title: z.string(),
    company: z.string(),
    source: sourceId,
    url: z.url(),
    applyUrl: z.url().nullable()
  })
  .strict()
export type ApplicationJobSummary = z.infer<typeof applicationJobSummary>

export function applicationJobFromPosting(
  posting: z.infer<typeof jobPosting>
): ApplicationJobSummary {
  return {
    id: posting.id,
    title: posting.title,
    company: posting.company,
    source: posting.source,
    url: posting.url,
    applyUrl: posting.applyUrl
  }
}

export const applicationPage = z
  .object({
    url: z.url(),
    title: z.string().max(500).nullable(),
    active: z.boolean()
  })
  .strict()
export type ApplicationPage = z.infer<typeof applicationPage>

export const applicationSessionView = z
  .object({
    session: applicationSession,
    job: applicationJobSummary,
    record: applicationRecord.nullable(),
    fields: z.array(applicationField),
    audit: z.array(applicationAuditEvent),
    page: applicationPage
  })
  .strict()
export type ApplicationSessionView = z.infer<typeof applicationSessionView>

export const applicationSessionSummary = z
  .object({
    session: applicationSession,
    job: applicationJobSummary,
    record: applicationRecord.nullable(),
    counts: applicationFieldCounts,
    active: z.boolean()
  })
  .strict()
export type ApplicationSessionSummary = z.infer<typeof applicationSessionSummary>

export const applicationsListInput = z
  .object({ limit: z.number().int().min(1).max(100).default(50) })
  .strict()

export const applicationsListOutput = z
  .object({ sessions: z.array(applicationSessionSummary) })
  .strict()

export const applicationsOpenInput = z.object({ jobId: uuid }).strict()
export const applicationsSessionInput = z.object({ sessionId: uuid }).strict()
export const applicationsMapInput = z.object({ sessionId: uuid }).strict()
export const applicationsFillInput = z.object({ sessionId: uuid }).strict()
export const applicationsCloseInput = z.object({ sessionId: uuid }).strict()
export const applicationsMarkAppliedInput = z.object({ sessionId: uuid }).strict()

export const applicationBounds = z
  .object({
    x: z.number().finite().min(-10_000).max(10_000),
    y: z.number().finite().min(-10_000).max(10_000),
    width: z.number().finite().min(0).max(10_000),
    height: z.number().finite().min(0).max(10_000)
  })
  .strict()

export const applicationsBoundsInput = z
  .object({ sessionId: uuid, bounds: applicationBounds.nullable() })
  .strict()
export const applicationsBoundsOutput = z.object({ visible: z.boolean() }).strict()

export const applicationsDecideInput = z
  .object({
    sessionId: uuid,
    fieldId: uuid,
    decision: z.enum(['approve', 'reject', 'reset'])
  })
  .strict()

export const applicationsAnswersOutput = z.object({ answers: z.array(applicationAnswer) }).strict()

export const applicationAnswerSaveInput = applicationAnswerDraft
  .extend({ id: uuid.optional() })
  .strict()
export const applicationAnswerSaveOutput = z.object({ answer: applicationAnswer }).strict()
export const applicationAnswerDeleteInput = z.object({ id: uuid }).strict()
export const applicationAnswerDeleteOutput = z.object({ deleted: z.boolean() }).strict()
