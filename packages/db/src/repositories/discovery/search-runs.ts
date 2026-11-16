import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { searchPlan, type SearchPlan } from '@job-ai/core'

export type SearchRunStatus = 'running' | 'ok' | 'partial' | 'failed'

export interface SearchRunRow {
  id: string
  savedSearchId: string | null
  plan: SearchPlan
  trigger: 'manual' | 'schedule'
  status: SearchRunStatus
  startedAt: string
  finishedAt: string | null
  foundCount: number
  newCount: number
  error: string | null
}

interface SearchRunDbRow {
  id: string
  saved_search_id: string | null
  plan: string
  trigger: 'manual' | 'schedule'
  status: SearchRunStatus
  started_at: string
  finished_at: string | null
  found_count: number
  new_count: number
  error: string | null
}

function searchRunFromRow(row: SearchRunDbRow): SearchRunRow {
  return {
    id: row.id,
    savedSearchId: row.saved_search_id,
    plan: searchPlan.parse(JSON.parse(row.plan)),
    trigger: row.trigger,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    foundCount: row.found_count,
    newCount: row.new_count,
    error: row.error
  }
}

export function createSearchRun(
  db: Database.Database,
  input: {
    savedSearchId?: string | null
    plan: SearchPlan
    trigger?: 'manual' | 'schedule'
    id?: string
  },
  now: string
): SearchRunRow {
  const id = input.id ?? randomUUID()
  db.prepare(
    `INSERT INTO search_runs
       (id, saved_search_id, plan, trigger, status, started_at, found_count, new_count)
     VALUES (?, ?, ?, ?, 'running', ?, 0, 0)`
  ).run(
    id,
    input.savedSearchId ?? null,
    JSON.stringify(searchPlan.parse(input.plan)),
    input.trigger ?? 'manual',
    now
  )

  const row = db.prepare('SELECT * FROM search_runs WHERE id = ?').get(id) as SearchRunDbRow
  return searchRunFromRow(row)
}

export function getSearchRun(db: Database.Database, id: string): SearchRunRow | null {
  const row = db.prepare('SELECT * FROM search_runs WHERE id = ?').get(id) as
    SearchRunDbRow | undefined
  return row ? searchRunFromRow(row) : null
}

export function finishSearchRun(
  db: Database.Database,
  input: {
    id: string
    status: SearchRunStatus
    foundCount: number
    newCount: number
    error?: string | null
  },
  now: string
): void {
  db.transaction(() => {
    db.prepare(
      `UPDATE search_runs
       SET status = ?, finished_at = ?, found_count = ?, new_count = ?, error = ?
       WHERE id = ?`
    ).run(input.status, now, input.foundCount, input.newCount, input.error ?? null, input.id)

    const run = db.prepare('SELECT saved_search_id FROM search_runs WHERE id = ?').get(input.id) as
      { saved_search_id: string | null } | undefined

    if (run?.saved_search_id) {
      db.prepare('UPDATE saved_searches SET last_run_at = ?, updated_at = ? WHERE id = ?').run(
        now,
        now,
        run.saved_search_id
      )
    }
  })()
}

export function listSearchRuns(db: Database.Database, limit = 20): SearchRunRow[] {
  const rows = db
    .prepare('SELECT * FROM search_runs ORDER BY started_at DESC LIMIT ?')
    .all(limit) as SearchRunDbRow[]
  return rows.map(searchRunFromRow)
}
