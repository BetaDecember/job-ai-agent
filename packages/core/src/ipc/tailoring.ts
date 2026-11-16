import { z } from 'zod'
import { uuid } from '../domain/common'
import { jobMatch, jobPosting } from '../domain/job'
import { resumeBlock, resumeVariant } from '../domain/profile'
import { tailoringSession, tailoringSessionSummary } from '../domain/tailoring'

export const tailoringQueueInput = z
  .object({ limit: z.number().int().min(1).max(100).default(50) })
  .strict()

export const tailoringQueueItem = z
  .object({
    posting: jobPosting,
    match: jobMatch.nullable(),
    session: tailoringSessionSummary.nullable()
  })
  .strict()

export const tailoringQueueOutput = z
  .object({
    jobs: z.array(tailoringQueueItem),
    threshold: z.number().int().min(0).max(100)
  })
  .strict()

export const tailoringProposeInput = z.object({ jobId: uuid }).strict()
export const tailoringSessionInput = z.object({ sessionId: uuid }).strict()

export const tailoringSessionView = z
  .object({
    session: tailoringSession,
    posting: jobPosting
  })
  .strict()

export const tailoringDecideInput = z
  .object({
    sessionId: uuid,
    editId: uuid,
    decision: z.enum(['accept', 'decline', 'reset'])
  })
  .strict()

export const tailoringApplyInput = z
  .object({ sessionId: uuid, name: z.string().trim().min(1).max(160).optional() })
  .strict()

export const tailoringApplyOutput = tailoringSessionView.extend({
  variant: resumeVariant,
  blocks: z.array(resumeBlock)
})

export const tailoringCoverLetterInput = z.object({ sessionId: uuid }).strict()

export const tailoringExportInput = z
  .object({
    sessionId: uuid,
    target: z.enum(['resume', 'coverLetter']),
    format: z.enum(['docx', 'pdf'])
  })
  .strict()

export const tailoringExportOutput = z
  .object({
    savedPath: z.string().nullable(),
    fileName: z.string().nullable(),
    bytes: z.number().int().nonnegative()
  })
  .strict()
