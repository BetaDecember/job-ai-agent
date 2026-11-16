import { z } from 'zod'
import { isoDateTime, uuid } from './common'
import { resumeBlockKind } from './profile'

/**
 * The tailor never rewrites the resume. It proposes edits to existing blocks,
 * and every proposed sentence must carry evidence that can be found verbatim in
 * the candidate's own material. Ungrounded proposals are kept for the audit
 * trail but can never be accepted.
 */
export const tailoringEditState = z.enum(['proposed', 'accepted', 'declined', 'ungrounded'])
export type TailoringEditState = z.infer<typeof tailoringEditState>

export const tailoringSessionStatus = z.enum(['draft', 'in_review', 'variant_created', 'exported'])
export type TailoringSessionStatus = z.infer<typeof tailoringSessionStatus>

export const groundedSentence = z.object({
  text: z.string().min(1),
  evidence: z.array(z.string().min(1)),
  grounded: z.boolean(),
  reason: z.string().nullable()
})
export type GroundedSentence = z.infer<typeof groundedSentence>

export const editGroundingReport = z.object({
  sentences: z.array(groundedSentence),
  droppedEvidence: z.number().int().nonnegative()
})
export type EditGroundingReport = z.infer<typeof editGroundingReport>

export const tailoringEdit = z.object({
  id: uuid,
  sessionId: uuid,
  baseBlockId: uuid,
  kind: resumeBlockKind,
  ordinal: z.number().int().nonnegative(),
  originalText: z.string(),
  proposedText: z.string(),
  rationale: z.string(),
  state: tailoringEditState,
  groundingReport: editGroundingReport,
  decidedAt: isoDateTime.nullable(),
  createdAt: isoDateTime
})
export type TailoringEdit = z.infer<typeof tailoringEdit>

export const tailoringRejection = z.object({
  blockId: uuid.nullable(),
  reason: z.string().min(1)
})
export type TailoringRejection = z.infer<typeof tailoringRejection>

export const tailoringCounts = z.object({
  proposed: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  declined: z.number().int().nonnegative(),
  ungrounded: z.number().int().nonnegative()
})
export type TailoringCounts = z.infer<typeof tailoringCounts>

export const coverLetterSentence = groundedSentence
export type CoverLetterSentence = GroundedSentence

export const coverLetter = z.object({
  id: uuid,
  jobId: uuid,
  sessionId: uuid,
  variantId: uuid.nullable(),
  subject: z.string(),
  body: z.string(),
  model: z.string(),
  sentences: z.array(coverLetterSentence),
  groundingReport: z.object({
    droppedSentences: z.number().int().nonnegative(),
    rejected: z.array(groundedSentence)
  }),
  createdAt: isoDateTime,
  updatedAt: isoDateTime
})
export type CoverLetter = z.infer<typeof coverLetter>

export const tailoringSessionSummary = z.object({
  id: uuid,
  jobId: uuid,
  baseVariantId: uuid,
  profileHash: z.string().min(1),
  status: tailoringSessionStatus,
  model: z.string(),
  counts: tailoringCounts,
  resultVariantId: uuid.nullable(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime
})
export type TailoringSessionSummary = z.infer<typeof tailoringSessionSummary>

export const tailoringSession = tailoringSessionSummary.extend({
  edits: z.array(tailoringEdit),
  coverLetter: coverLetter.nullable(),
  groundingReport: z.object({
    rejected: z.array(tailoringRejection),
    notes: z.array(z.string())
  })
})
export type TailoringSession = z.infer<typeof tailoringSession>

/** What the tailor model is allowed to return. */
export const tailorSentenceProposal = z.object({
  text: z.string().trim().min(1).max(1200),
  evidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(4)
})
export type TailorSentenceProposal = z.infer<typeof tailorSentenceProposal>

export const tailorEditProposal = z.object({
  blockId: uuid,
  sentences: z.array(tailorSentenceProposal).min(1).max(12),
  rationale: z.string().trim().min(1).max(800)
})
export type TailorEditProposal = z.infer<typeof tailorEditProposal>

export const tailorOutput = z.object({
  edits: z.array(tailorEditProposal).max(12),
  notes: z.array(z.string().trim().min(1).max(400)).max(10)
})
export type TailorOutput = z.infer<typeof tailorOutput>

/** What the writer model is allowed to return. The subject is built locally. */
export const writerSentenceProposal = z.object({
  text: z.string().trim().min(1).max(1200),
  evidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(4)
})
export type WriterSentenceProposal = z.infer<typeof writerSentenceProposal>

export const writerOutput = z.object({
  sentences: z.array(writerSentenceProposal).min(3).max(14)
})
export type WriterOutput = z.infer<typeof writerOutput>
