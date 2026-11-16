import { z } from 'zod'
import type { MatchVerdict } from './job'

/** Settings key for the score a posting must reach to enter the tailoring queue. */
export const SCREENING_THRESHOLD_SETTING = 'screening.threshold'
export const DEFAULT_SCREENING_THRESHOLD = 70

export const prefilterReason = z.enum(['seniority', 'skills', 'timezone'])
export type PrefilterReason = z.infer<typeof prefilterReason>

/**
 * What the analyst is allowed to return. The score and rationale are required;
 * every matched signal must carry a verbatim quote so the grounding checker can
 * verify it before it reaches the user.
 */
export const analystSignal = z.object({
  label: z.string().trim().min(1).max(120),
  evidence: z.string().trim().min(1).max(1000)
})
export type AnalystSignal = z.infer<typeof analystSignal>

export const analystOutput = z.object({
  score: z.number().int().min(0).max(100),
  rationale: z.string().trim().min(1).max(2000),
  matchedSignals: z.array(analystSignal).max(20),
  missingSignals: z.array(z.string().trim().min(1).max(120)).max(20)
})
export type AnalystOutput = z.infer<typeof analystOutput>

export function verdictForScore(score: number): MatchVerdict {
  if (score >= 80) return 'strong'
  if (score >= 60) return 'possible'
  return 'weak'
}

export function clampThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SCREENING_THRESHOLD
  return Math.min(100, Math.max(0, Math.round(value)))
}
