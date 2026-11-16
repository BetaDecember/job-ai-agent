import { randomUUID } from 'node:crypto'
import {
  createTailoringSession,
  finishAgentRun,
  getJob,
  getProfile,
  getTailoringSession,
  findReusableTailoringSession,
  listResumeBlocks,
  listResumeVariants,
  profileHashOf,
  recordLlmCall,
  replaceTailoringSession,
  type ModelRow,
  type TailoringEditWrite,
  type TailoringSessionWrite
} from '@job-ai/db'
import { StructuredOutputError, type TokenUsage } from '@job-ai/llm'
import type { runTailoring } from '@job-ai/agents'
import type { ResumeBlock, ResumeVariant, TailoringSession } from '@job-ai/core'
import { requireDatabase } from './db'
import type { AgentModelResolution } from './agent-resolution'
import type { ExportResume } from './materials-export'

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function estimateCost(model: ModelRow, usage: TokenUsage): number {
  const prompt = model.capability.promptPricePerMillion
  const completion = model.capability.completionPricePerMillion
  return (
    (prompt === null ? 0 : (usage.promptTokens / 1_000_000) * prompt) +
    (completion === null ? 0 : (usage.completionTokens / 1_000_000) * completion)
  )
}

export interface TailoringContext {
  profile: NonNullable<ReturnType<typeof getProfile>>
  variant: ResumeVariant
  blocks: ResumeBlock[]
  profileHash: string
}

export function tailoringContext(): TailoringContext {
  const db = requireDatabase()
  const profile = getProfile(db)
  if (!profile) throw new Error('Save your profile before tailoring a resume')

  const variant = listResumeVariants(db).find((candidate) => candidate.isDefault) ?? null
  if (!variant) throw new Error('Import a resume before tailoring a resume')

  const blocks = listResumeBlocks(db, variant.id)
  if (blocks.length === 0) throw new Error('The default resume has no blocks to edit')

  return {
    profile,
    variant,
    blocks,
    profileHash: profileHashOf(profile, blocks)
  }
}

export function sessionView(sessionId: string) {
  const session = getTailoringSession(requireDatabase(), sessionId)
  if (!session) throw new Error('Tailoring session not found')
  const posting = getJob(requireDatabase(), session.jobId)
  if (!posting) throw new Error('The job for this session no longer exists')
  return { session, posting }
}

export function requireSession(sessionId: string): TailoringSession {
  const session = getTailoringSession(requireDatabase(), sessionId)
  if (!session) throw new Error('Tailoring session not found')
  return session
}

export function recordFailure(
  runId: string,
  resolution: AgentModelResolution,
  cause: unknown,
  now: string
): void {
  const failure = cause instanceof StructuredOutputError ? cause : null
  if (!failure) return

  recordLlmCall(
    requireDatabase(),
    {
      agentRunId: runId,
      provider: resolution.providerId,
      model: resolution.modelId,
      promptTokens: failure.usage.promptTokens,
      completionTokens: failure.usage.completionTokens,
      costUsd: estimateCost(resolution.model, failure.usage),
      latencyMs: failure.latencyMs,
      status: 'error'
    },
    now
  )
}

export function failRun(
  runId: string,
  resolution: AgentModelResolution,
  cause: unknown,
  now: string
): void {
  recordFailure(runId, resolution, cause, now)
  finishAgentRun(requireDatabase(), { id: runId, status: 'failed', error: messageOf(cause) }, now)
}

export function toEditWrites(
  edits: Awaited<ReturnType<typeof runTailoring>>['edits']
): TailoringEditWrite[] {
  return edits.map((edit) => ({
    baseBlockId: edit.baseBlockId,
    kind: edit.kind,
    ordinal: edit.ordinal,
    originalText: edit.originalText,
    proposedText: edit.proposedText,
    rationale: edit.rationale,
    state: edit.state,
    groundingReport: edit.groundingReport
  }))
}

export function writeSession(input: {
  jobId: string
  context: TailoringContext
  model: string
  edits: TailoringEditWrite[]
  groundingReport: TailoringSessionWrite['groundingReport']
  now: string
}): string {
  const db = requireDatabase()
  const reusable = findReusableTailoringSession(
    db,
    input.jobId,
    input.context.variant.id,
    input.context.profileHash
  )
  const write: TailoringSessionWrite = {
    id: reusable ?? randomUUID(),
    jobId: input.jobId,
    baseVariantId: input.context.variant.id,
    profileHash: input.context.profileHash,
    model: input.model,
    groundingReport: input.groundingReport,
    edits: input.edits,
    now: input.now
  }

  if (reusable) {
    replaceTailoringSession(db, write)
    return reusable
  }
  createTailoringSession(db, write)
  return write.id
}

export function exportResumeInput(
  context: TailoringContext,
  variantName: string,
  blocks: readonly ResumeBlock[]
): ExportResume {
  return {
    name: variantName,
    fullName: context.profile.fullName,
    email: context.profile.email,
    phone: context.profile.phone,
    city: context.profile.city,
    countryCode: context.profile.countryCode,
    headline: context.profile.headline,
    summary: context.profile.summary,
    links: context.profile.links,
    blocks: blocks.map((block) => ({ kind: block.kind, text: block.text }))
  }
}
