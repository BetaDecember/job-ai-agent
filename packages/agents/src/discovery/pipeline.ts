import type { JobPosting } from '@job-ai/core'
import type { ConnectorHealth, FetchContext, JobSource } from '@job-ai/connectors'
import {
  compilePlan,
  dedupePostings,
  filterPostings,
  type BoardSlug,
  type CompiledPlan,
  type DiscoveryStore,
  type RejectReason,
  type SearchPlan
} from '@job-ai/core'

export interface DiscoveryOptions {
  plan: SearchPlan
  runId: string
  sources: readonly JobSource[]
  store: DiscoveryStore
  boards?: readonly BoardSlug[]
  now?: () => string
  minIntervalMs?: number
  signal?: AbortSignal
  /** Per-source state sink. A degraded source never aborts the run. */
  health?: ConnectorHealth
  /** Upper bound on enrichments per call. The rest stay queued for a resume. */
  maxEnrichments?: number
}

export interface DiscoveryResult {
  compiled: CompiledPlan
  found: number
  duplicates: number
  kept: number
  newJobs: number
  enriched: number
  failedEnrichments: number
  pending: number
  rejected: Record<RejectReason, number>
  warnings: string[]
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export async function runDiscovery(options: DiscoveryOptions): Promise<DiscoveryResult> {
  const now = options.now ?? (() => new Date().toISOString())
  const signal = options.signal ?? new AbortController().signal
  const minIntervalMs = options.minIntervalMs ?? 0
  const compiled = compilePlan(options.plan, { boards: options.boards })

  const byId = new Map(options.sources.map((source) => [source.meta.id, source]))
  const warnings: string[] = []
  const collected: JobPosting[] = []
  const rejected: Record<RejectReason, number> = {
    title: 0,
    date: 0,
    location: 0,
    remote: 0
  }
  const context: FetchContext = { signal, minIntervalMs, now }

  for (const target of compiled.targets) {
    if (signal.aborted) break

    const source = byId.get(target.source)
    if (!source) {
      warnings.push(`${target.source} is not configured; target skipped.`)
      continue
    }

    try {
      const result = await source.fetchIndex(target, context)
      collected.push(...result.postings)
      warnings.push(...result.warnings.map((warning) => `${target.source}: ${warning}`))
      options.health?.markOk(target.source, now())
    } catch (cause) {
      if (signal.aborted) break
      const reason = message(cause)
      warnings.push(`${target.source} index failed: ${reason}`)
      options.health?.markDegraded(target.source, reason, now())
    }
  }

  const deduped = dedupePostings(collected)
  const filtered = filterPostings(deduped.kept, options.plan, now())

  for (const rejectedPosting of filtered.rejected) {
    rejected[rejectedPosting.reason] += 1
  }

  let newJobs = 0
  for (const entry of filtered.kept) {
    const saved = options.store.savePosting(entry.posting)
    if (saved.inserted) newJobs += 1
    if (!saved.enrichedAt) {
      options.store.enqueueEnrichment(saved.id, now())
    }
  }

  let enriched = 0
  let failedEnrichments = 0
  let processed = 0
  const maxEnrichments = options.maxEnrichments ?? 200
  const unavailable = new Set<string>()

  while (!signal.aborted && processed < maxEnrichments) {
    const batch = options.store.pendingEnrichments(maxEnrichments - processed)
    if (batch.length === 0) break

    let progressed = false

    for (const item of batch) {
      if (signal.aborted) break

      const source = byId.get(item.posting.source)
      if (!source) {
        if (!unavailable.has(item.posting.source)) {
          unavailable.add(item.posting.source)
          warnings.push(
            `${item.posting.source} is not configured; its queued enrichments stay pending.`
          )
        }
        continue
      }

      progressed = true
      processed += 1

      try {
        const enrichedPosting = await source.enrich(item.posting, context)
        options.store.completeEnrichment(
          item.queueId,
          { ...enrichedPosting, id: item.posting.id },
          now()
        )
        enriched += 1
        options.health?.markOk(item.posting.source, now())
      } catch (cause) {
        if (signal.aborted) break
        const reason = message(cause)
        failedEnrichments += 1
        options.store.failEnrichment(item.queueId, reason, now())
        options.health?.markDegraded(item.posting.source, reason, now())
        warnings.push(
          `Enrichment failed for ${item.posting.title} at ${item.posting.company}: ${reason}`
        )
      }
    }

    if (!progressed) break
  }

  return {
    compiled,
    found: collected.length,
    duplicates: deduped.duplicates,
    kept: filtered.kept.length,
    newJobs,
    enriched,
    failedEnrichments,
    pending: options.store.countPending(),
    rejected,
    warnings
  }
}
