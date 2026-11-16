import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { DiscoveryStore, JobPosting, QueuedEnrichment } from '@job-ai/core'
import { hashOf, postingFromRow, saveJob, type JobRow } from './jobs'

interface QueueRow {
  queue_id: string
  job_id: string
}

export function enqueueEnrichment(
  db: Database.Database,
  jobId: string,
  now: string
): string | null {
  const existing = db
    .prepare(
      `SELECT id FROM job_queue
       WHERE job_id = ? AND stage = 'enrich' AND state IN ('pending', 'running')
       LIMIT 1`
    )
    .get(jobId) as { id: string } | undefined

  if (existing) return existing.id

  const id = randomUUID()
  db.prepare(
    `INSERT INTO job_queue (id, job_id, state, stage, attempts, created_at, updated_at)
     VALUES (?, ?, 'pending', 'enrich', 0, ?, ?)`
  ).run(id, jobId, now, now)

  return id
}

export function pendingEnrichments(db: Database.Database, limit: number): QueuedEnrichment[] {
  const rows = db
    .prepare(
      `SELECT q.id AS queue_id, q.job_id AS job_id
       FROM job_queue q
       WHERE q.stage = 'enrich' AND q.state = 'pending'
       ORDER BY q.created_at, q.rowid
       LIMIT ?`
    )
    .all(limit) as QueueRow[]

  const result: QueuedEnrichment[] = []
  for (const row of rows) {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(row.job_id) as JobRow | undefined
    if (!job) continue
    result.push({ queueId: row.queue_id, posting: postingFromRow(db, job) })
  }
  return result
}

export function countPendingEnrichments(db: Database.Database): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM job_queue WHERE stage = 'enrich' AND state = 'pending'")
    .get() as { count: number }
  return row.count
}

export function completeEnrichment(
  db: Database.Database,
  queueId: string,
  posting: JobPosting,
  now: string
): void {
  db.transaction(() => {
    db.prepare(
      `UPDATE jobs SET description_text = ?, enriched_at = ?, content_hash = ? WHERE id = ?`
    ).run(posting.descriptionText, now, hashOf(posting.descriptionText), posting.id)

    db.prepare(
      `UPDATE job_queue SET state = 'done', last_error = NULL, updated_at = ? WHERE id = ?`
    ).run(now, queueId)
  })()
}

export function failEnrichment(
  db: Database.Database,
  queueId: string,
  error: string,
  now: string
): void {
  db.prepare(
    `UPDATE job_queue
     SET state = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ?
     WHERE id = ?`
  ).run(error, now, queueId)
}

export function createDiscoveryStore(db: Database.Database): DiscoveryStore {
  return {
    savePosting: (posting) => saveJob(db, posting),
    enqueueEnrichment: (jobId, now) => enqueueEnrichment(db, jobId, now),
    pendingEnrichments: (limit) => pendingEnrichments(db, limit),
    countPending: () => countPendingEnrichments(db),
    completeEnrichment: (queueId, posting, now) => completeEnrichment(db, queueId, posting, now),
    failEnrichment: (queueId, error, now) => failEnrichment(db, queueId, error, now)
  }
}
