import { chmodSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { app } from 'electron'
import {
  appliedMigrations,
  closeDatabase,
  databaseSizeBytes,
  migrate,
  migrations,
  openDatabase,
  type AppliedMigration
} from '@job-ai/db'

let handle: Database.Database | null = null
let filePath = ''
let bootMs = 0

export interface DatabaseBootResult {
  path: string
  migrations: number
  bootMs: number
}

/** SQLite creates the WAL and SHM beside the database; all three are private. */
function hardenDatabaseFiles(path: string): void {
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    if (!existsSync(file)) continue
    try {
      chmodSync(file, 0o600)
    } catch {
      // Best effort. The process umask already makes new files owner-only.
    }
  }
}

export function initDatabase(): DatabaseBootResult {
  if (handle) return { path: filePath, migrations: appliedMigrations(handle).length, bootMs }

  filePath = join(app.getPath('userData'), 'job-ai-agent.db')
  const startedAt = performance.now()
  handle = openDatabase({ path: filePath })

  const result = migrate(handle, migrations)
  hardenDatabaseFiles(filePath)
  bootMs = Math.round(performance.now() - startedAt)
  console.log(
    `[db] applied=${result.applied.length} skipped=${result.skipped.length} bootMs=${bootMs} file=${filePath}`
  )

  return { path: filePath, migrations: appliedMigrations(handle).length, bootMs }
}

export function requireDatabase(): Database.Database {
  if (!handle) throw new Error('Database has not been initialised')
  return handle
}

export function databaseFilePath(): string {
  return filePath
}

export function databaseBytes(): number {
  return handle ? databaseSizeBytes(handle) : 0
}

export function databaseBootMs(): number {
  return bootMs
}

export function migrationRecords(): AppliedMigration[] {
  return handle ? appliedMigrations(handle) : []
}

export function shutdownDatabase(): void {
  if (!handle) return
  closeDatabase(handle)
  handle = null
}
