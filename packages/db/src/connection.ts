import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'

export interface OpenDatabaseOptions {
  /** `:memory:` is supported and is used by tests. */
  path: string
  readonly?: boolean
}

export function openDatabase({ path, readonly = false }: OpenDatabaseOptions): Database.Database {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true })
  }

  const db = new Database(path, { readonly })

  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  db.pragma('synchronous = NORMAL')

  return db
}

export function databaseSizeBytes(db: Database.Database): number {
  const pageCount = db.pragma('page_count', { simple: true }) as number
  const pageSize = db.pragma('page_size', { simple: true }) as number
  return pageCount * pageSize
}

export function closeDatabase(db: Database.Database): void {
  if (db.open) db.close()
}
