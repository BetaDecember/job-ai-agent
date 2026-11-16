import type Database from 'better-sqlite3'

export interface SettingRecord {
  key: string
  value: unknown
  updatedAt: string
}

export type SettingLookup = { found: true; value: unknown; updatedAt: string } | { found: false }

interface SettingRow {
  key: string
  value: string
  updated_at: string
}

function decode(row: SettingRow): SettingRecord {
  let parsed: unknown
  try {
    parsed = JSON.parse(row.value)
  } catch (cause) {
    throw new Error(`Setting "${row.key}" holds invalid JSON and cannot be read`, { cause })
  }
  return { key: row.key, value: parsed, updatedAt: row.updated_at }
}

export function getSetting(db: Database.Database, key: string): SettingLookup {
  const row = db.prepare('SELECT key, value, updated_at FROM settings WHERE key = ?').get(key) as
    SettingRow | undefined
  if (!row) return { found: false }
  const record = decode(row)
  return { found: true, value: record.value, updatedAt: record.updatedAt }
}

export function setSetting(
  db: Database.Database,
  key: string,
  value: unknown,
  now: () => string = () => new Date().toISOString()
): string {
  const updatedAt = now()
  const encoded = JSON.stringify(value ?? null)
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, encoded, updatedAt)
  return updatedAt
}

export function deleteSetting(db: Database.Database, key: string): boolean {
  const result = db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  return result.changes > 0
}

export function listSettings(db: Database.Database): SettingRecord[] {
  const rows = db
    .prepare('SELECT key, value, updated_at FROM settings ORDER BY key ASC')
    .all() as SettingRow[]
  return rows.map(decode)
}
