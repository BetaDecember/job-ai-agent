import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting, QueuedEnrichment, SearchPlan, SourceId } from '@job-ai/core'
import { ConnectorHealth } from '@job-ai/connectors'
import type { JobSource } from '@job-ai/connectors'
import type { DiscoveryStore } from '@job-ai/core'
import { runDiscovery } from './pipeline'

const NOW = '2026-10-23T12:00:00.000Z'

function job(overrides: Partial<JobPosting> = {}): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Backend Engineer',
    company: 'Acme',
    companySlug: null,
    url: `https://example.com/jobs/${randomUUID()}`,
    applyUrl: null,
    descriptionText: null,
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-20T00:00:00.000Z',
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [
      {
        raw: 'Remote',
        scope: 'anywhere',
        workMode: 'remote',
        countryCodes: [],
        region: null,
        city: null,
        confidence: 0.6,
        evidence: 'remote',
        isPrimary: true
      }
    ],
    ...overrides
  }
}

function source(
  id: SourceId,
  postings: JobPosting[],
  enrich?: (posting: JobPosting) => Promise<JobPosting>
): JobSource {
  return {
    meta: {
      id,
      label: id,
      scope: 'global',
      requiresKey: false,
      requiresSlug: false
    },
    fetchIndex: async () => ({ postings, warnings: [] }),
    enrich: async (posting) =>
      enrich
        ? enrich(posting)
        : { ...posting, descriptionText: 'Full description', enrichedAt: NOW }
  }
}

function plan(overrides: Partial<SearchPlan> = {}): SearchPlan {
  return {
    titles: ['Backend Engineer'],
    titleMode: 'any',
    location: { kind: 'remote_anywhere' },
    datePosted: '30d',
    sources: ['remoteok', 'remotive'],
    maxPerSource: 100,
    remoteOnly: true,
    ...overrides
  }
}

class MemoryStore implements DiscoveryStore {
  jobs = new Map<string, JobPosting>()
  private sourceKeys = new Map<string, string>()
  queue = new Map<string, { jobId: string; state: 'pending' | 'done' | 'failed'; error?: string }>()

  savePosting(posting: JobPosting): { id: string; inserted: boolean; enrichedAt: string | null } {
    const key = `${posting.source}:${posting.sourceJobId}`
    const existingId = this.sourceKeys.get(key)

    if (existingId) {
      const previous = this.jobs.get(existingId)
      const enrichedAt = posting.enrichedAt ?? previous?.enrichedAt ?? null
      this.jobs.set(existingId, { ...posting, id: existingId, enrichedAt })
      return { id: existingId, inserted: false, enrichedAt }
    }

    const id = randomUUID()
    this.sourceKeys.set(key, id)
    const enrichedAt = posting.enrichedAt ?? null
    this.jobs.set(id, { ...posting, id, enrichedAt })
    return { id, inserted: true, enrichedAt }
  }

  enqueueEnrichment(jobId: string, now: string): string | null {
    void now
    for (const [id, entry] of this.queue) {
      if (entry.jobId === jobId && entry.state === 'pending') return id
    }
    const id = randomUUID()
    this.queue.set(id, { jobId, state: 'pending' })
    return id
  }

  pendingEnrichments(limit: number): QueuedEnrichment[] {
    const rows: QueuedEnrichment[] = []
    for (const [queueId, entry] of this.queue) {
      if (entry.state !== 'pending') continue
      const posting = this.jobs.get(entry.jobId)
      if (posting) rows.push({ queueId, posting })
      if (rows.length >= limit) break
    }
    return rows
  }

  countPending(): number {
    return [...this.queue.values()].filter((entry) => entry.state === 'pending').length
  }

  completeEnrichment(queueId: string, posting: JobPosting, now: string): void {
    this.jobs.set(posting.id, { ...posting, enrichedAt: now })
    const entry = this.queue.get(queueId)
    if (entry) entry.state = 'done'
  }

  failEnrichment(queueId: string, error: string, now: string): void {
    void now
    const entry = this.queue.get(queueId)
    if (entry) {
      entry.state = 'failed'
      entry.error = error
    }
  }
}

describe('runDiscovery', () => {
  it('dedupes, filters and enriches only survivors', async () => {
    const p1 = job()
    const p2 = job({ title: 'Product Designer' })
    const p3 = job({
      company: 'Beta',
      url: 'https://example.com/jobs/us-only',
      locations: [
        {
          raw: 'Remote (US)',
          scope: 'country',
          workMode: 'remote',
          countryCodes: ['US'],
          region: null,
          city: null,
          confidence: 0.9,
          evidence: 'US',
          isPrimary: true
        }
      ]
    })

    const store = new MemoryStore()
    const result = await runDiscovery({
      runId: 'run-1',
      plan: plan(),
      now: () => NOW,
      store,
      sources: [
        source('remoteok', [p1, p2]),
        source('remotive', [{ ...p1, url: 'https://www.example.com/jobs/?utm_source=x' }, p3])
      ]
    })

    expect(result.found).toBe(4)
    expect(result.duplicates).toBe(1)
    expect(result.kept).toBe(1)
    expect(result.newJobs).toBe(1)
    expect(result.enriched).toBe(1)
    expect(result.pending).toBe(0)
    expect(result.rejected).toMatchObject({ title: 1, location: 1 })
    expect(store.jobs.size).toBe(1)
    expect([...store.jobs.values()][0]?.descriptionText).toBe('Full description')
  })

  it('stops at the enrichment budget and resumes from the queue', async () => {
    const store = new MemoryStore()
    const sources = [
      source('remoteok', [job({ company: 'Acme' }), job({ company: 'Beta' })]),
      source('remotive', [])
    ]

    const first = await runDiscovery({
      runId: 'run-1',
      plan: plan(),
      now: () => NOW,
      store,
      sources,
      maxEnrichments: 1
    })

    expect(first.kept).toBe(2)
    expect(first.enriched).toBe(1)
    expect(first.pending).toBe(1)

    const second = await runDiscovery({
      runId: 'run-1',
      plan: plan(),
      now: () => NOW,
      store,
      sources,
      maxEnrichments: 10
    })

    expect(second.newJobs).toBe(0)
    expect(second.enriched).toBe(1)
    expect(second.pending).toBe(0)
  })

  it('marks a failed enrichment without aborting the run', async () => {
    const store = new MemoryStore()
    const health = new ConnectorHealth()
    const result = await runDiscovery({
      runId: 'run-1',
      plan: plan(),
      now: () => NOW,
      store,
      health,
      sources: [
        source('remoteok', [job()], async () => {
          throw new Error('fetch blocked')
        }),
        source('remotive', [])
      ]
    })

    expect(result.failedEnrichments).toBe(1)
    expect(result.pending).toBe(0)
    expect(result.warnings.join(' ')).toContain('fetch blocked')
    expect([...store.queue.values()][0]?.state).toBe('failed')
    expect(health.get('remoteok')).toMatchObject({ state: 'degraded', lastError: 'fetch blocked' })
  })

  it('keeps a run alive when one source degrades, and passes the clock', async () => {
    let seenClock: string | undefined
    const health = new ConnectorHealth()
    const healthy = source('remotive', [job()])
    const observed: JobSource = {
      ...healthy,
      fetchIndex: async (_target, context) => {
        seenClock = context.now?.()
        return { postings: [job({ source: 'remotive' })], warnings: [] }
      }
    }
    const failing: JobSource = {
      ...source('remoteok', []),
      fetchIndex: async () => {
        throw new Error('RemoteOK is down')
      }
    }

    const result = await runDiscovery({
      runId: 'run-1',
      plan: plan(),
      now: () => NOW,
      store: new MemoryStore(),
      health,
      sources: [failing, observed]
    })

    expect(result.kept).toBe(1)
    expect(seenClock).toBe(NOW)
    expect(result.warnings.join(' ')).toContain('RemoteOK is down')
    expect(health.get('remoteok')).toMatchObject({
      state: 'degraded',
      lastError: 'RemoteOK is down',
      changedAt: NOW
    })
    expect(health.get('remotive')).toMatchObject({ state: 'ok' })
  })

  it('warns instead of throwing when a source is unavailable', async () => {
    const result = await runDiscovery({
      runId: 'run-1',
      plan: plan({ sources: ['remoteok', 'himalayas'] }),
      now: () => NOW,
      store: new MemoryStore(),
      sources: [source('remoteok', [])]
    })

    expect(result.warnings.join(' ')).toContain('himalayas is not configured')
  })
})
