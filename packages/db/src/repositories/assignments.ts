import type Database from 'better-sqlite3'
import { agentRole, type AgentRole, type AssignmentRecord } from '@job-ai/core'

interface AssignmentRow {
  role: string
  provider_id: string
  model_id: string
  updated_at: string
}

function toRecord(row: AssignmentRow): AssignmentRecord {
  return {
    role: agentRole.parse(row.role),
    providerId: row.provider_id,
    modelId: row.model_id,
    updatedAt: row.updated_at
  }
}

export function listAssignments(db: Database.Database): AssignmentRecord[] {
  const rows = db
    .prepare(
      `SELECT role, provider_id, model_id, updated_at
         FROM model_assignments
        ORDER BY role ASC`
    )
    .all() as AssignmentRow[]

  return rows.map(toRecord)
}

export function getAssignment(db: Database.Database, role: AgentRole): AssignmentRecord | null {
  const row = db
    .prepare(
      `SELECT role, provider_id, model_id, updated_at
         FROM model_assignments
        WHERE role = ?`
    )
    .get(role) as AssignmentRow | undefined

  return row ? toRecord(row) : null
}

export function setAssignment(
  db: Database.Database,
  role: AgentRole,
  providerId: string,
  modelId: string,
  updatedAt: string
): AssignmentRecord {
  db.prepare(
    `INSERT INTO model_assignments (role, provider_id, model_id, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (role) DO UPDATE SET
       provider_id = excluded.provider_id,
       model_id = excluded.model_id,
       updated_at = excluded.updated_at`
  ).run(role, providerId, modelId, updatedAt)

  return { role, providerId, modelId, updatedAt }
}

export function clearAssignment(db: Database.Database, role: AgentRole): boolean {
  return db.prepare('DELETE FROM model_assignments WHERE role = ?').run(role).changes > 0
}
