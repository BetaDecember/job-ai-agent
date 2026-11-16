import type Database from 'better-sqlite3'

export interface ProviderRow {
  id: string
  kind: 'builtin' | 'custom'
  label: string
  baseUrl: string
  authStyle: 'none' | 'bearer' | 'header'
  headerName: string | null
  modelsPath: string
  discovery: 'discover' | 'static'
  createdAt: string
  updatedAt: string
}

interface RawProviderRow {
  id: string
  kind: 'builtin' | 'custom'
  label: string
  base_url: string
  auth_style: 'none' | 'bearer' | 'header'
  header_name: string | null
  models_path: string
  discovery: 'discover' | 'static'
  created_at: string
  updated_at: string
}

const SELECT = `SELECT id, kind, label, base_url, auth_style, header_name, models_path, discovery, created_at, updated_at FROM providers`

function map(row: RawProviderRow): ProviderRow {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    baseUrl: row.base_url,
    authStyle: row.auth_style,
    headerName: row.header_name,
    modelsPath: row.models_path,
    discovery: row.discovery,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listProviders(db: Database.Database): ProviderRow[] {
  const rows = db.prepare(`${SELECT} ORDER BY kind, label`).all() as RawProviderRow[]
  return rows.map(map)
}

export function getProvider(db: Database.Database, id: string): ProviderRow | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as RawProviderRow | undefined
  return row ? map(row) : null
}

export interface ProviderWrite {
  id: string
  label: string
  baseUrl: string
  authStyle: 'none' | 'bearer' | 'header'
  headerName: string | null
  modelsPath: string
  discovery: 'discover' | 'static'
}

export function upsertCustomProvider(
  db: Database.Database,
  input: ProviderWrite,
  now: string
): ProviderRow {
  const existing = getProvider(db, input.id)
  if (existing?.kind === 'builtin') {
    throw new Error('Built-in providers cannot be modified')
  }

  db.prepare(
    `INSERT INTO providers
       (id, kind, label, base_url, auth_style, header_name, models_path, discovery, created_at, updated_at)
     VALUES (?, 'custom', ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       label = excluded.label,
       base_url = excluded.base_url,
       auth_style = excluded.auth_style,
       header_name = excluded.header_name,
       models_path = excluded.models_path,
       discovery = excluded.discovery,
       updated_at = excluded.updated_at
     WHERE providers.kind = 'custom'`
  ).run(
    input.id,
    input.label,
    input.baseUrl,
    input.authStyle,
    input.headerName,
    input.modelsPath,
    input.discovery,
    now,
    now
  )

  const saved = getProvider(db, input.id)
  if (!saved) throw new Error('Provider could not be saved')
  return saved
}

export function deleteCustomProvider(db: Database.Database, id: string): boolean {
  const result = db.prepare("DELETE FROM providers WHERE id = ? AND kind = 'custom'").run(id)
  return result.changes > 0
}

export function providerExists(db: Database.Database, id: string): boolean {
  const row = db.prepare('SELECT 1 AS present FROM providers WHERE id = ?').get(id) as
    { present: number } | undefined
  return Boolean(row)
}
