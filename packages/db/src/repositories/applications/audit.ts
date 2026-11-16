import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  applicationAuditEvent,
  type ApplicationAuditAction,
  type ApplicationAuditEvent
} from '@job-ai/core'
import { jsonObject } from './shared'

interface AuditRow {
  id: string
  session_id: string
  field_id: string | null
  action: string
  detail: string
  created_at: string
}

function toAudit(row: AuditRow): ApplicationAuditEvent {
  return applicationAuditEvent.parse({
    id: row.id,
    sessionId: row.session_id,
    fieldId: row.field_id,
    action: row.action,
    detail: jsonObject(row.detail),
    createdAt: row.created_at
  })
}

export interface ApplicationAuditWrite {
  sessionId: string
  fieldId?: string | null
  action: ApplicationAuditAction
  detail?: Record<string, unknown>
  now: string
}

export function recordApplicationAudit(
  db: Database.Database,
  write: ApplicationAuditWrite
): ApplicationAuditEvent {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO application_audit (id, session_id, field_id, action, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    write.sessionId,
    write.fieldId ?? null,
    write.action,
    JSON.stringify(write.detail ?? {}),
    write.now
  )

  const row = db.prepare('SELECT * FROM application_audit WHERE id = ?').get(id) as
    AuditRow | undefined
  if (!row) throw new Error('Application audit row disappeared after insertion')
  return toAudit(row)
}

export function listApplicationAudit(
  db: Database.Database,
  sessionId: string
): ApplicationAuditEvent[] {
  const rows = db
    .prepare(
      'SELECT * FROM application_audit WHERE session_id = ? ORDER BY created_at ASC, rowid ASC'
    )
    .all(sessionId) as AuditRow[]
  return rows.map(toAudit)
}
