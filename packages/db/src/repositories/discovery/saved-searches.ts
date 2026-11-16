import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { searchPlan, type SearchPlan } from '@job-ai/core'

export interface SavedSearchRow {
  id: string
  name: string
  plan: SearchPlan
  scheduleCron: string | null
  enabled: boolean
  lastRunAt: string | null
  createdAt: string
  updatedAt: string
}

interface SavedSearchDbRow {
  id: string
  name: string
  plan: string
  schedule_cron: string | null
  enabled: number
  last_run_at: string | null
  created_at: string
  updated_at: string
}

function savedSearchFromRow(row: SavedSearchDbRow): SavedSearchRow {
  return {
    id: row.id,
    name: row.name,
    plan: searchPlan.parse(JSON.parse(row.plan)),
    scheduleCron: row.schedule_cron,
    enabled: row.enabled === 1,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listSavedSearches(db: Database.Database): SavedSearchRow[] {
  const rows = db
    .prepare('SELECT * FROM saved_searches ORDER BY updated_at DESC')
    .all() as SavedSearchDbRow[]
  return rows.map(savedSearchFromRow)
}

export function getSavedSearch(db: Database.Database, id: string): SavedSearchRow | null {
  const row = db.prepare('SELECT * FROM saved_searches WHERE id = ?').get(id) as
    SavedSearchDbRow | undefined
  return row ? savedSearchFromRow(row) : null
}

export interface SavedSearchWrite {
  id?: string
  name: string
  plan: SearchPlan
  scheduleCron?: string | null
  enabled?: boolean
}

export function saveSavedSearch(
  db: Database.Database,
  input: SavedSearchWrite,
  now: string
): SavedSearchRow {
  const plan = searchPlan.parse(input.plan)
  const name = input.name.trim()
  if (!name) throw new Error('Saved search needs a name')

  const existing = input.id ? getSavedSearch(db, input.id) : null
  const id = existing?.id ?? input.id ?? randomUUID()

  if (existing) {
    db.prepare(
      `UPDATE saved_searches
       SET name = ?, plan = ?, schedule_cron = ?, enabled = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      name,
      JSON.stringify(plan),
      input.scheduleCron ?? existing.scheduleCron,
      (input.enabled ?? existing.enabled) ? 1 : 0,
      now,
      id
    )
  } else {
    db.prepare(
      `INSERT INTO saved_searches
         (id, name, plan, schedule_cron, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      name,
      JSON.stringify(plan),
      input.scheduleCron ?? null,
      (input.enabled ?? true) ? 1 : 0,
      now,
      now
    )
  }

  const saved = getSavedSearch(db, id)
  if (!saved) throw new Error('Saved search disappeared while writing')
  return saved
}

export function deleteSavedSearch(db: Database.Database, id: string): boolean {
  const result = db.prepare('DELETE FROM saved_searches WHERE id = ?').run(id)
  return result.changes > 0
}
