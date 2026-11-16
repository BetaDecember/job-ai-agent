import {
  groundAnalystOutput,
  heuristicMatch,
  prefilterPosting,
  verdictForScore,
  type JobMatch,
  type JobPosting,
  type Profile,
  type ResumeBlock
} from '@job-ai/core'
import { StructuredOutputError, type GenerationPath, type TokenUsage } from '@job-ai/llm'
import type { Analyst } from './analyst'

export interface ScreeningOptions {
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
  profileHash: string
  jobs: readonly JobPosting[]
  threshold: number
  analyst?: Analyst | null
  /** Why no analyst is available, surfaced on every heuristic fallback. */
  fallbackReason?: string | null
  concurrency?: number
  now?: () => string
}

export interface ScreeningItem {
  match: JobMatch
  thresholdMet: boolean
  queue: boolean
  groundingReport: Record<string, unknown>
  usage: TokenUsage | null
  latencyMs: number | null
  structuredPath: GenerationPath | null
}

export interface ScreeningResult {
  profileHash: string
  threshold: number
  considered: number
  screened: number
  model: number
  heuristic: number
  rejected: number
  queued: number
  promptTokens: number
  completionTokens: number
  warnings: string[]
  items: ScreeningItem[]
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function emptyUsage(): TokenUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
}

function addUsage(target: TokenUsage, source: TokenUsage): void {
  target.promptTokens += source.promptTokens
  target.completionTokens += source.completionTokens
  target.totalTokens += source.totalTokens
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0

  const workers = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (true) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await task(items[index] as T)
    }
  })

  await Promise.all(workers)
  return results
}

function fallbackMatch(
  options: ScreeningOptions,
  posting: JobPosting,
  createdAt: string,
  reason: string | null
): JobMatch {
  const base = heuristicMatch({
    profile: options.profile,
    resumeBlocks: options.resumeBlocks,
    posting,
    profileHash: options.profileHash,
    createdAt
  })

  if (!reason) return base

  return {
    ...base,
    rationale: `Heuristic fallback — ${reason}. ${base.rationale}`
  }
}

export async function runScreening(options: ScreeningOptions): Promise<ScreeningResult> {
  const createdAt = (options.now ?? (() => new Date().toISOString()))()
  const threshold = Math.min(100, Math.max(0, Math.round(options.threshold)))
  const fallbackReason = options.analyst
    ? null
    : (options.fallbackReason ?? 'No analyst model is assigned in Providers')

  const items = await mapLimit(options.jobs, options.concurrency ?? 3, async (posting) => {
    const prefilter = prefilterPosting(options.profile, posting)
    if (!prefilter.passed) {
      const match: JobMatch = {
        jobId: posting.id,
        profileHash: options.profileHash,
        score: 0,
        verdict: 'rejected',
        rationale: `Pre-filter rejected — ${prefilter.detail ?? prefilter.reason ?? 'hard requirement not met'}.`,
        matchedSignals: [],
        missingSignals: [],
        model: 'heuristic',
        scorer: 'heuristic',
        createdAt
      }

      return {
        match,
        thresholdMet: false,
        queue: false,
        groundingReport: { prefilter: prefilter.reason },
        usage: null,
        latencyMs: null,
        structuredPath: null
      } satisfies ScreeningItem
    }

    if (options.analyst) {
      try {
        const scored = await options.analyst.score({
          profile: options.profile,
          resumeBlocks: options.resumeBlocks,
          posting
        })
        const grounded = groundAnalystOutput({
          output: scored.output,
          posting,
          profile: options.profile,
          resumeBlocks: options.resumeBlocks
        })

        if (!grounded.ok || !grounded.output) {
          throw new Error(grounded.reason ?? 'analyst output failed grounding')
        }

        const score = grounded.output.score
        return {
          match: {
            jobId: posting.id,
            profileHash: options.profileHash,
            score,
            verdict: verdictForScore(score),
            rationale: grounded.output.rationale,
            matchedSignals: grounded.output.matchedSignals.map((signal) => signal.label),
            missingSignals: grounded.output.missingSignals,
            model: scored.model,
            scorer: 'model',
            createdAt
          },
          thresholdMet: score >= threshold,
          queue: score >= threshold,
          groundingReport: {
            droppedMatched: grounded.droppedMatched,
            droppedMissing: grounded.droppedMissing,
            structuredPath: scored.path
          },
          usage: scored.usage,
          latencyMs: scored.latencyMs,
          structuredPath: scored.path
        } satisfies ScreeningItem
      } catch (cause) {
        const reason = messageOf(cause)
        const base = fallbackMatch(options, posting, createdAt, reason)
        const failure = cause instanceof StructuredOutputError ? cause : null
        return {
          match: base,
          thresholdMet: base.score >= threshold,
          queue: base.score >= threshold,
          groundingReport: {
            fallback: reason,
            ...(failure ? { failedAttempts: failure.attempts } : {})
          },
          usage: failure ? failure.usage : null,
          latencyMs: failure ? failure.latencyMs : null,
          structuredPath: null
        } satisfies ScreeningItem
      }
    }

    const base = fallbackMatch(options, posting, createdAt, fallbackReason)
    return {
      match: base,
      thresholdMet: base.score >= threshold,
      queue: base.score >= threshold,
      groundingReport: { fallback: fallbackReason },
      usage: null,
      latencyMs: null,
      structuredPath: null
    } satisfies ScreeningItem
  })

  const usage = emptyUsage()
  let model = 0
  let heuristic = 0
  let rejected = 0
  let queued = 0

  for (const item of items) {
    if (item.match.scorer === 'model') model += 1
    else heuristic += 1
    if (item.usage) addUsage(usage, item.usage)
    if (item.match.verdict === 'rejected') rejected += 1
    if (item.queue) queued += 1
  }

  const warnings: string[] = []
  const prefilterCounts = new Map<string, number>()
  for (const item of items) {
    const reason = item.groundingReport.prefilter
    if (typeof reason === 'string') {
      prefilterCounts.set(reason, (prefilterCounts.get(reason) ?? 0) + 1)
    }
  }
  if (prefilterCounts.size > 0) {
    const detail = [...prefilterCounts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([reason, count]) => `${reason} (${count})`)
      .join(', ')
    warnings.push(`Pre-filter rejected ${rejected} posting${rejected === 1 ? '' : 's'}: ${detail}.`)
  }

  const fallbackCounts = new Map<string, number>()
  for (const item of items) {
    const reason = item.groundingReport.fallback
    if (typeof reason === 'string' && reason.length > 0) {
      fallbackCounts.set(reason, (fallbackCounts.get(reason) ?? 0) + 1)
    }
  }
  for (const [reason, count] of [...fallbackCounts.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    warnings.push(`Heuristic fallback for ${count} posting${count === 1 ? '' : 's'}: ${reason}.`)
  }

  return {
    profileHash: options.profileHash,
    threshold,
    considered: options.jobs.length,
    screened: items.length,
    model,
    heuristic,
    rejected,
    queued,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    warnings,
    items
  }
}
