import type Database from 'better-sqlite3'

export interface SealedSecret {
  provider: string
  label: string
  ciphertext: string
  iv: string
  authTag: string
  keyVersion: number
}

export interface SecretRow {
  provider: string
  label: string
  ciphertext: string
  iv: string
  auth_tag: string
  key_version: number
  updated_at: string
}

export function readSecret(
  db: Database.Database,
  provider: string,
  label: string
): SealedSecret | null {
  const row = db
    .prepare(
      'SELECT provider, label, ciphertext, iv, auth_tag, key_version FROM secrets WHERE provider = ? AND label = ?'
    )
    .get(provider, label) as Omit<SecretRow, 'updated_at'> | undefined

  if (!row) return null

  return {
    provider: row.provider,
    label: row.label,
    ciphertext: row.ciphertext,
    iv: row.iv,
    authTag: row.auth_tag,
    keyVersion: row.key_version
  }
}

export function writeSecret(db: Database.Database, secret: SealedSecret, now: string): string {
  db.prepare(
    `INSERT INTO secrets (id, provider, label, ciphertext, iv, auth_tag, key_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (provider, label) DO UPDATE SET
       ciphertext = excluded.ciphertext,
       iv = excluded.iv,
       auth_tag = excluded.auth_tag,
       key_version = excluded.key_version,
       updated_at = excluded.updated_at`
  ).run(
    `${secret.provider}:${secret.label}`,
    secret.provider,
    secret.label,
    secret.ciphertext,
    secret.iv,
    secret.authTag,
    secret.keyVersion,
    now,
    now
  )

  return now
}

export function deleteSecret(db: Database.Database, provider: string, label: string): boolean {
  const result = db
    .prepare('DELETE FROM secrets WHERE provider = ? AND label = ?')
    .run(provider, label)

  return result.changes > 0
}

export function deleteSecretsForProvider(db: Database.Database, provider: string): number {
  const result = db.prepare('DELETE FROM secrets WHERE provider = ?').run(provider)
  return result.changes
}

export function listSecrets(
  db: Database.Database
): Array<{ provider: string; label: string; updatedAt: string }> {
  const rows = db
    .prepare('SELECT provider, label, updated_at FROM secrets ORDER BY provider, label')
    .all() as Array<Pick<SecretRow, 'provider' | 'label' | 'updated_at'>>

  return rows.map((row) => ({
    provider: row.provider,
    label: row.label,
    updatedAt: row.updated_at
  }))
}
