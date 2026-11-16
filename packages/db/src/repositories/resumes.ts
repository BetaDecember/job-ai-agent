import type Database from 'better-sqlite3'
import {
  resumeBlockKind,
  resumeSourceFormat,
  type ResumeBlock,
  type ResumeBlockKind,
  type ResumeSourceFormat,
  type ResumeVariant
} from '@job-ai/core'

interface VariantRow {
  id: string
  name: string
  source_format: string
  source_path: string | null
  is_default: number
  created_at: string
  updated_at: string
  block_count?: number
}

interface BlockRow {
  id: string
  variant_id: string
  kind: string
  ordinal: number
  text: string
  meta: string
}

export interface ResumeVariantSummary extends ResumeVariant {
  blockCount: number
}

export interface ResumeBlockWrite {
  id: string
  kind: ResumeBlockKind
  ordinal: number
  text: string
  meta: Record<string, unknown>
}

export interface ResumeVariantWrite {
  id: string
  name: string
  sourceFormat: ResumeSourceFormat
  sourcePath: string | null
  isDefault: boolean
  blocks: ResumeBlockWrite[]
  now: string
}

function toVariant(row: VariantRow): ResumeVariant {
  return {
    id: row.id,
    name: row.name,
    sourceFormat: resumeSourceFormat.parse(row.source_format),
    sourcePath: row.source_path,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toBlock(row: BlockRow): ResumeBlock {
  return {
    id: row.id,
    variantId: row.variant_id,
    kind: resumeBlockKind.parse(row.kind),
    ordinal: row.ordinal,
    text: row.text,
    meta: JSON.parse(row.meta) as Record<string, unknown>
  }
}

export function listResumeVariants(db: Database.Database): ResumeVariantSummary[] {
  const rows = db
    .prepare(
      `SELECT v.*,
              (SELECT COUNT(*) FROM resume_blocks b WHERE b.variant_id = v.id) AS block_count
         FROM resume_variants v
        ORDER BY v.created_at DESC, v.rowid DESC`
    )
    .all() as VariantRow[]

  return rows.map((row) => ({ ...toVariant(row), blockCount: row.block_count ?? 0 }))
}

export function getResumeVariant(db: Database.Database, id: string): ResumeVariant | null {
  const row = db.prepare('SELECT * FROM resume_variants WHERE id = ?').get(id) as
    VariantRow | undefined
  return row ? toVariant(row) : null
}

export function listResumeBlocks(db: Database.Database, variantId: string): ResumeBlock[] {
  const rows = db
    .prepare('SELECT * FROM resume_blocks WHERE variant_id = ? ORDER BY rowid ASC')
    .all(variantId) as BlockRow[]

  return rows.map(toBlock)
}

export function createResumeVariant(
  db: Database.Database,
  input: ResumeVariantWrite
): ResumeVariant {
  const insertVariant = db.prepare(
    `INSERT INTO resume_variants
       (id, name, source_format, source_path, is_default, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  const insertBlock = db.prepare(
    `INSERT INTO resume_blocks (id, variant_id, kind, ordinal, text, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )

  const existing = db.prepare('SELECT COUNT(*) AS count FROM resume_variants').get() as {
    count: number
  }
  const isDefault = input.isDefault || existing.count === 0

  db.transaction(() => {
    if (isDefault) {
      db.prepare('UPDATE resume_variants SET is_default = 0').run()
    }

    insertVariant.run(
      input.id,
      input.name,
      input.sourceFormat,
      input.sourcePath,
      isDefault ? 1 : 0,
      input.now,
      input.now
    )

    for (const block of input.blocks) {
      insertBlock.run(
        block.id,
        input.id,
        block.kind,
        block.ordinal,
        block.text,
        JSON.stringify(block.meta),
        input.now
      )
    }
  })()

  const created = getResumeVariant(db, input.id)
  if (!created) throw new Error('Resume variant was not persisted')
  return created
}

export function setDefaultResumeVariant(
  db: Database.Database,
  id: string,
  now: string
): ResumeVariant | null {
  const existing = getResumeVariant(db, id)
  if (!existing) return null

  db.transaction(() => {
    db.prepare('UPDATE resume_variants SET is_default = 0 WHERE is_default = 1').run()
    db.prepare('UPDATE resume_variants SET is_default = 1, updated_at = ? WHERE id = ?').run(
      now,
      id
    )
  })()

  return getResumeVariant(db, id)
}

export function deleteResumeVariant(db: Database.Database, id: string): boolean {
  const existing = getResumeVariant(db, id)
  if (!existing) return false

  db.transaction(() => {
    db.prepare('DELETE FROM resume_variants WHERE id = ?').run(id)

    if (existing.isDefault) {
      db.prepare(
        `UPDATE resume_variants
            SET is_default = 1
          WHERE id = (SELECT id FROM resume_variants ORDER BY created_at DESC, rowid DESC LIMIT 1)`
      ).run()
    }
  })()

  return true
}
