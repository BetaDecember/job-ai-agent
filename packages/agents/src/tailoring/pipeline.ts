import {
  coverLetterBody,
  coverLetterSubject,
  groundTailorOutput,
  groundWriterOutput,
  type GroundedSentence,
  type GroundedTailorEditProposal,
  type JobPosting,
  type Profile,
  type ResumeBlock
} from '@job-ai/core'
import type { GenerationPath, TokenUsage } from '@job-ai/llm'
import type { Tailor } from './tailor'
import type { Writer } from './writer'

export interface TailoringOptions {
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
  posting: JobPosting
  tailor: Tailor
}

export interface TailoringResult {
  model: string
  path: GenerationPath
  usage: TokenUsage
  latencyMs: number
  edits: GroundedTailorEditProposal[]
  rejected: { blockId: string | null; reason: string }[]
  notes: string[]
}

export async function runTailoring(options: TailoringOptions): Promise<TailoringResult> {
  const proposal = await options.tailor.propose({
    profile: options.profile,
    resumeBlocks: options.resumeBlocks,
    posting: options.posting
  })
  const grounded = groundTailorOutput({
    output: proposal.output,
    profile: options.profile,
    resumeBlocks: options.resumeBlocks
  })

  return {
    model: proposal.model,
    path: proposal.path,
    usage: proposal.usage,
    latencyMs: proposal.latencyMs,
    edits: grounded.edits,
    rejected: grounded.rejected,
    notes: grounded.notes
  }
}

export interface CoverLetterOptions {
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
  posting: JobPosting
  writer: Writer
}

export interface CoverLetterResult {
  model: string
  path: GenerationPath
  usage: TokenUsage
  latencyMs: number
  subject: string
  body: string
  sentences: GroundedSentence[]
  rejected: GroundedSentence[]
  droppedSentences: number
  ok: boolean
  reason: string | null
}

export async function runCoverLetter(options: CoverLetterOptions): Promise<CoverLetterResult> {
  const draft = await options.writer.draft({
    profile: options.profile,
    resumeBlocks: options.resumeBlocks,
    posting: options.posting
  })
  const grounded = groundWriterOutput({
    output: draft.output,
    profile: options.profile,
    resumeBlocks: options.resumeBlocks,
    posting: options.posting
  })

  return {
    model: draft.model,
    path: draft.path,
    usage: draft.usage,
    latencyMs: draft.latencyMs,
    subject: coverLetterSubject(options.posting),
    body: coverLetterBody({ sentences: grounded.sentences, profile: options.profile }),
    sentences: grounded.sentences,
    rejected: grounded.rejected,
    droppedSentences: grounded.droppedSentences,
    ok: grounded.ok,
    reason: grounded.reason
  }
}
