import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  applicationField,
  applicationOption,
  type ApplicationField,
  type ApplicationFieldState,
  type ApplicationFieldType,
  type ApplicationOption,
  type ApplicationProvenance
} from '@job-ai/core'

interface FieldRow {
  id: string
  session_id: string
  backend_node_id: number
  node_id: string
  label: string
  group_label: string | null
  field_type: string
  required: number
  options: string
  proposed_value: string | null
  provenance: string
  source_label: string | null
  confidence: number
  state: string
  reason: string | null
  filled_at: string | null
  created_at: string
  updated_at: string
}

function optionsFrom(value: string): ApplicationOption[] {
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    const checked = parsed.flatMap((entry) => {
      const result = applicationOption.safeParse(entry)
      return result.success ? [result.data] : []
    })
    return checked
  } catch {
    return []
  }
}

function toField(row: FieldRow): ApplicationField {
  return applicationField.parse({
    id: row.id,
    sessionId: row.session_id,
    backendNodeId: row.backend_node_id,
    nodeId: row.node_id,
    label: row.label,
    groupLabel: row.group_label,
    fieldType: row.field_type,
    required: row.required === 1,
    options: optionsFrom(row.options),
    proposedValue: row.proposed_value,
    provenance: row.provenance,
    sourceLabel: row.source_label,
    confidence: row.confidence,
    state: row.state,
    reason: row.reason,
    filledAt: row.filled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })
}

export interface ApplicationFieldWrite {
  backendNodeId: number
  nodeId: string
  label: string
  groupLabel: string | null
  fieldType: ApplicationFieldType
  required: boolean
  options: ApplicationOption[]
  proposedValue: string | null
  provenance: ApplicationProvenance
  sourceLabel: string | null
  confidence: number
  state: ApplicationFieldState
  reason: string | null
}

/**
 * Mapping replaces the field list for a session. Older audit rows keep their
 * own label and value detail even though their `field_id` is nulled by the FK.
 */
export function replaceApplicationFields(
  db: Database.Database,
  sessionId: string,
  writes: readonly ApplicationFieldWrite[],
  now: string
): ApplicationField[] {
  const insert = db.prepare(
    `INSERT INTO application_fields
       (id, session_id, backend_node_id, node_id, label, group_label, field_type, required,
        options, proposed_value, provenance, source_label, confidence, state, reason,
        filled_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
  )

  db.transaction(() => {
    db.prepare('DELETE FROM application_fields WHERE session_id = ?').run(sessionId)
    for (const write of writes) {
      insert.run(
        randomUUID(),
        sessionId,
        write.backendNodeId,
        write.nodeId,
        write.label,
        write.groupLabel,
        write.fieldType,
        write.required ? 1 : 0,
        JSON.stringify(write.options),
        write.proposedValue,
        write.provenance,
        write.sourceLabel,
        write.confidence,
        write.state,
        write.reason,
        now,
        now
      )
    }
  })()

  return listApplicationFields(db, sessionId)
}

export function listApplicationFields(
  db: Database.Database,
  sessionId: string
): ApplicationField[] {
  const rows = db
    .prepare('SELECT * FROM application_fields WHERE session_id = ? ORDER BY rowid ASC')
    .all(sessionId) as FieldRow[]
  return rows.map(toField)
}

export function getApplicationField(
  db: Database.Database,
  sessionId: string,
  fieldId: string
): ApplicationField | null {
  const row = db
    .prepare('SELECT * FROM application_fields WHERE session_id = ? AND id = ?')
    .get(sessionId, fieldId) as FieldRow | undefined
  return row ? toField(row) : null
}

export function decideApplicationField(
  db: Database.Database,
  sessionId: string,
  fieldId: string,
  decision: 'approve' | 'reject' | 'reset',
  now: string
): ApplicationField | null {
  const field = getApplicationField(db, sessionId, fieldId)
  if (!field) return null

  if (field.state === 'filled' || field.state === 'failed') {
    throw new Error('This field has already been sent to the form')
  }
  if (field.state === 'blocked' || field.state === 'manual') {
    throw new Error('This field has no safe proposal to decide')
  }
  if (decision === 'approve' && field.state !== 'proposed') {
    throw new Error('Only an undecided field can be approved')
  }
  if (decision === 'reject' && field.state !== 'proposed') {
    return field
  }
  if (decision === 'reset' && field.state !== 'approved' && field.state !== 'rejected') {
    return field
  }

  const nextState: ApplicationFieldState =
    decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'proposed'

  db.prepare('UPDATE application_fields SET state = ?, updated_at = ? WHERE id = ?').run(
    nextState,
    now,
    fieldId
  )
  return getApplicationField(db, sessionId, fieldId)
}

export function markApplicationField(
  db: Database.Database,
  sessionId: string,
  fieldId: string,
  state: 'filled' | 'failed',
  reason: string | null,
  now: string
): ApplicationField | null {
  const field = getApplicationField(db, sessionId, fieldId)
  if (!field) return null
  if (field.state !== 'approved' && field.state !== 'failed') {
    throw new Error('Only an approved field can be filled')
  }

  db.prepare(
    `UPDATE application_fields
        SET state = ?, reason = ?, filled_at = ?, updated_at = ?
      WHERE id = ?`
  ).run(state, reason, state === 'filled' ? now : null, now, fieldId)

  return getApplicationField(db, sessionId, fieldId)
}
