import { createHash } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { Migration } from './migrations/001-init'

export interface AppliedMigration {
  id: string
  checksum: string
  appliedAt: string
}

export class MigrationError extends Error {
  constructor(
    message: string,
    readonly migrationId: string,
    options?: { cause?: unknown }
  ) {
    super(message, options)
    this.name = 'MigrationError'
  }
}

export function checksumOf(sql: string): string {
  return createHash('sha256').update(sql).digest('hex')
}

const CREATE_LEDGER = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  id         TEXT PRIMARY KEY,
  checksum   TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
`

function ensureLedger(db: Database.Database): void {
  db.exec(CREATE_LEDGER)
}

export function appliedMigrations(db: Database.Database): AppliedMigration[] {
  ensureLedger(db)
  const rows = db
    .prepare('SELECT id, checksum, applied_at FROM schema_migrations ORDER BY id ASC')
    .all() as { id: string; checksum: string; applied_at: string }[]
  return rows.map((row) => ({ id: row.id, checksum: row.checksum, appliedAt: row.applied_at }))
}

export interface MigrateOptions {
  now?: () => string
}

export interface MigrateResult {
  applied: string[]
  skipped: string[]
}

/**
 * Applies pending migrations in order, each inside a transaction.
 *
 * A checksum mismatch means an already-applied migration was edited or the
 * database was written outside the app. We refuse to continue rather than guess:
 * a wrong schema is worse than a stopped app.
 */
export function migrate(
  db: Database.Database,
  migrations: readonly Migration[],
  options: MigrateOptions = {}
): MigrateResult {
  const now = options.now ?? (() => new Date().toISOString())
  ensureLedger(db)

  const known = new Map(appliedMigrations(db).map((record) => [record.id, record] as const))
  const applied: string[] = []
  const skipped: string[] = []

  const insert = db.prepare(
    'INSERT INTO schema_migrations (id, checksum, applied_at) VALUES (?, ?, ?)'
  )

  for (const migration of migrations) {
    const checksum = checksumOf(migration.sql)
    const existing = known.get(migration.id)

    if (existing) {
      if (existing.checksum !== checksum) {
        throw new MigrationError(
          `Migration ${migration.id} was modified after it was applied. ` +
            'Revert the edit and add a new migration instead.',
          migration.id
        )
      }
      skipped.push(migration.id)
      continue
    }

    const run = db.transaction(() => {
      db.exec(migration.sql)
      insert.run(migration.id, checksum, now())
    })

    try {
      run()
      applied.push(migration.id)
    } catch (cause) {
      throw new MigrationError(`Migration ${migration.id} failed and rolled back`, migration.id, {
        cause
      })
    }
  }

  return { applied, skipped }
}
