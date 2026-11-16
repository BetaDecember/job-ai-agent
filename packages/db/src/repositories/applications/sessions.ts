import type Database from 'better-sqlite3'
import {
  applicationSession,
  type ApplicationMapReport,
  type ApplicationSession,
  type ApplicationSessionStatus
} from '@job-ai/core'
import { EMPTY_APPLICATION_MAP_REPORT, reportFrom } from './shared'

interface SessionRow {
  id: string
  job_id: string
  url: string
  page_title: string | null
  profile_hash: string
  status: string
  model: string
  mapping_report: string
  created_at: string
  updated_at: string
}

function toSession(row: SessionRow): ApplicationSession {
  return applicationSession.parse({
    id: row.id,
    jobId: row.job_id,
    url: row.url,
    pageTitle: row.page_title,
    profileHash: row.profile_hash,
    status: row.status,
    model: row.model,
    mapReport: reportFrom(row.mapping_report),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })
}

export interface ApplicationSessionWrite {
  id: string
  jobId: string
  url: string
  pageTitle?: string | null
  profileHash: string
  model?: string
  mapReport?: ApplicationMapReport
  now: string
}

export function createApplicationSession(
  db: Database.Database,
  write: ApplicationSessionWrite
): ApplicationSession {
  db.prepare(
    `INSERT INTO application_sessions
       (id, job_id, url, page_title, profile_hash, status, model, mapping_report, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
  ).run(
    write.id,
    write.jobId,
    write.url,
    write.pageTitle ?? null,
    write.profileHash,
    write.model ?? '',
    JSON.stringify(write.mapReport ?? EMPTY_APPLICATION_MAP_REPORT),
    write.now,
    write.now
  )

  const row = db.prepare('SELECT * FROM application_sessions WHERE id = ?').get(write.id) as
    SessionRow | undefined
  if (!row) throw new Error('Application session disappeared after creation')
  return toSession(row)
}

export function getApplicationSession(
  db: Database.Database,
  id: string
): ApplicationSession | null {
  const row = db.prepare('SELECT * FROM application_sessions WHERE id = ?').get(id) as
    SessionRow | undefined
  return row ? toSession(row) : null
}

export function listApplicationSessions(db: Database.Database, limit = 50): ApplicationSession[] {
  const rows = db
    .prepare('SELECT * FROM application_sessions ORDER BY created_at DESC LIMIT ?')
    .all(limit) as SessionRow[]
  return rows.map(toSession)
}

export function listApplicationSessionsForJob(
  db: Database.Database,
  jobId: string,
  limit = 20
): ApplicationSession[] {
  const rows = db
    .prepare('SELECT * FROM application_sessions WHERE job_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(jobId, limit) as SessionRow[]
  return rows.map(toSession)
}

export interface ApplicationSessionPatch {
  url?: string
  pageTitle?: string | null
  status?: ApplicationSessionStatus
  model?: string
  mapReport?: ApplicationMapReport
}

export function updateApplicationSession(
  db: Database.Database,
  id: string,
  patch: ApplicationSessionPatch,
  now: string
): ApplicationSession | null {
  const current = getApplicationSession(db, id)
  if (!current) return null

  db.prepare(
    `UPDATE application_sessions
        SET url = ?, page_title = ?, status = ?, model = ?, mapping_report = ?, updated_at = ?
      WHERE id = ?`
  ).run(
    patch.url ?? current.url,
    patch.pageTitle === undefined ? current.pageTitle : patch.pageTitle,
    patch.status ?? current.status,
    patch.model ?? current.model,
    JSON.stringify(patch.mapReport ?? current.mapReport),
    now,
    id
  )

  return getApplicationSession(db, id)
}
