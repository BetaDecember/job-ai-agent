import type { JobPosting } from '../domain/job'

/** A store the discovery pipeline persists through. SQLite implements this. */
export interface DiscoveryStore {
  /**
   * Upserts a posting and returns its stable row id. `inserted` distinguishes a
   * genuinely new posting from an update, which drives the run's new count.
   */
  savePosting(posting: JobPosting): { id: string; inserted: boolean; enrichedAt: string | null }
  /** Queues an enrichment unless one is already pending or running. */
  enqueueEnrichment(jobId: string, now: string): string | null
  /** Oldest pending enrichments first. */
  pendingEnrichments(limit: number): QueuedEnrichment[]
  countPending(): number
  completeEnrichment(queueId: string, posting: JobPosting, now: string): void
  failEnrichment(queueId: string, error: string, now: string): void
}

export interface QueuedEnrichment {
  queueId: string
  posting: JobPosting
}
