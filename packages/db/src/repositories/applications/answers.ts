import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  applicationAnswer,
  type ApplicationAnswer,
  type ApplicationAnswerDraft
} from '@job-ai/core'

interface AnswerRow {
  id: string
  question: string
  answer: string
  tags: string
  created_at: string
  updated_at: string
}

function tagsFrom(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === 'string')
      : []
  } catch {
    return []
  }
}

function toAnswer(row: AnswerRow): ApplicationAnswer {
  return applicationAnswer.parse({
    id: row.id,
    question: row.question,
    answer: row.answer,
    tags: tagsFrom(row.tags),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })
}

export function listApplicationAnswers(db: Database.Database): ApplicationAnswer[] {
  const rows = db
    .prepare('SELECT * FROM application_answers ORDER BY updated_at DESC, rowid ASC')
    .all() as AnswerRow[]
  return rows.map(toAnswer)
}

export function getApplicationAnswer(db: Database.Database, id: string): ApplicationAnswer | null {
  const row = db.prepare('SELECT * FROM application_answers WHERE id = ?').get(id) as
    AnswerRow | undefined
  return row ? toAnswer(row) : null
}

export function saveApplicationAnswer(
  db: Database.Database,
  draft: ApplicationAnswerDraft,
  now: string,
  id?: string
): ApplicationAnswer {
  const answerId = id ?? randomUUID()
  const existing = id ? getApplicationAnswer(db, id) : null

  if (existing) {
    db.prepare(
      'UPDATE application_answers SET question = ?, answer = ?, tags = ?, updated_at = ? WHERE id = ?'
    ).run(draft.question, draft.answer, JSON.stringify(draft.tags), now, answerId)
  } else {
    db.prepare(
      `INSERT INTO application_answers (id, question, answer, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(answerId, draft.question, draft.answer, JSON.stringify(draft.tags), now, now)
  }

  const saved = getApplicationAnswer(db, answerId)
  if (!saved) throw new Error('Answer disappeared after saving')
  return saved
}

export function deleteApplicationAnswer(db: Database.Database, id: string): boolean {
  return db.prepare('DELETE FROM application_answers WHERE id = ?').run(id).changes > 0
}
