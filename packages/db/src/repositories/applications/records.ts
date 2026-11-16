import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { applicationRecord, type ApplicationRecord, type ApplicationStatus } from '@job-ai/core'

interface ApplicationRow {
  id: string
  job_id: string
  status: string
  applied_at: string | null
  resume_variant_id: string | null
  cover_letter_id: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

function toApplication(row: ApplicationRow): ApplicationRecord {
  return applicationRecord.parse({
    id: row.id,
    jobId: row.job_id,
    status: row.status,
    appliedAt: row.applied_at,
    resumeVariantId: row.resume_variant_id,
    coverLetterId: row.cover_letter_id,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })
}

export interface ApplicationRecordWrite {
  jobId: string
  status: ApplicationStatus
  appliedAt?: string | null
  resumeVariantId?: string | null
  coverLetterId?: string | null
  notes?: string | null
  now: string
}

export function upsertApplicationRecord(
  db: Database.Database,
  write: ApplicationRecordWrite
): ApplicationRecord {
  const existing = getApplicationRecordForJob(db, write.jobId)
  if (existing) {
    db.prepare(
      `UPDATE applications
          SET status = ?, applied_at = ?, resume_variant_id = ?, cover_letter_id = ?,
              notes = ?, updated_at = ?
        WHERE id = ?`
    ).run(
      write.status,
      write.appliedAt === undefined ? existing.appliedAt : write.appliedAt,
      write.resumeVariantId === undefined ? existing.resumeVariantId : write.resumeVariantId,
      write.coverLetterId === undefined ? existing.coverLetterId : write.coverLetterId,
      write.notes === undefined ? existing.notes : write.notes,
      write.now,
      existing.id
    )
    const updated = getApplicationRecordForJob(db, write.jobId)
    if (!updated) throw new Error('Application record disappeared after update')
    return updated
  }

  const id = randomUUID()
  db.prepare(
    `INSERT INTO applications
       (id, job_id, status, applied_at, resume_variant_id, cover_letter_id, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    write.jobId,
    write.status,
    write.appliedAt ?? null,
    write.resumeVariantId ?? null,
    write.coverLetterId ?? null,
    write.notes ?? null,
    write.now,
    write.now
  )

  const created = getApplicationRecordForJob(db, write.jobId)
  if (!created) throw new Error('Application record disappeared after creation')
  return created
}

export function getApplicationRecordForJob(
  db: Database.Database,
  jobId: string
): ApplicationRecord | null {
  const row = db.prepare('SELECT * FROM applications WHERE job_id = ?').get(jobId) as
    ApplicationRow | undefined
  return row ? toApplication(row) : null
}

export function listApplicationRecords(db: Database.Database, limit = 100): ApplicationRecord[] {
  const rows = db
    .prepare('SELECT * FROM applications ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as ApplicationRow[]
  return rows.map(toApplication)
}
