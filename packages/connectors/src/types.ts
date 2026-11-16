import type { JobPosting, QueryTarget, SourceId } from '@job-ai/core'

export type ConnectorScope = 'global' | 'country_scoped' | 'board_slug'

export interface ConnectorMeta {
  id: SourceId
  label: string
  scope: ConnectorScope
  requiresKey: boolean
  requiresSlug: boolean
  /** Shown with results when the source asks for credit. */
  attribution?: string
}

export interface FetchContext {
  signal: AbortSignal
  /** Minimum milliseconds between requests to the same host. */
  minIntervalMs: number
  /** Clock override for deterministic tests. */
  now?: () => string
}

export interface FetchResult {
  postings: JobPosting[]
  /** Sources report partial failure rather than throwing the whole run. */
  warnings: string[]
}

export interface JobSource {
  meta: ConnectorMeta
  fetchIndex(target: QueryTarget, context: FetchContext): Promise<FetchResult>
  enrich(posting: JobPosting, context: FetchContext): Promise<JobPosting>
}

export const KEYLESS_SOURCES: readonly SourceId[] = [
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'remoteok',
  'remotive',
  'arbeitnow',
  'himalayas'
]
