import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  coverLetter,
  editGroundingReport,
  tailoringEdit,
  tailoringSession,
  tailoringSessionSummary,
  type CoverLetter,
  type GroundedSentence,
  type ResumeBlockKind,
  type TailoringCounts,
  type TailoringEditState,
  type TailoringSession,
  type TailoringSessionSummary,
  type TailoringSessionStatus
} from '@job-ai/core'
import type { JobWithMatch } from './matches'
import { getMatch } from './matches'
import { getJob } from './discovery'

interface SessionRow {
  id: string
  job_id: string
  base_variant_id: string
  profile_hash: string
  status: string
  model: string
  grounding_report: string
  result_variant_id: string | null
  created_at: string
  updated_at: string
  proposed_count: number
  accepted_count: number
  declined_count: number
  ungrounded_count: number
}

interface EditRow {
  id: string
  session_id: string
  base_block_id: string
  kind: string
  ordinal: number
  original_text: string
  proposed_text: string
  rationale: string
  state: string
  grounding_report: string
  decided_at: string | null
  created_at: string
}

interface LetterRow {
  id: string
  job_id: string
  session_id: string | null
  variant_id: string | null
  subject: string
  body: string
  model: string
  grounding_report: string
  sentence_report: string
  created_at: string
  updated_at: string
}

export interface TailoringEditWrite {
  baseBlockId: string
  kind: ResumeBlockKind
  ordinal: number
  originalText: string
  proposedText: string
  rationale: string
  state: Exclude<TailoringEditState, 'accepted' | 'declined'>
  groundingReport: {
    sentences: GroundedSentence[]
    droppedEvidence: number
  }
}

export interface TailoringSessionWrite {
  id: string
  jobId: string
  baseVariantId: string
  profileHash: string
  model: string
  groundingReport: {
    rejected: { blockId: string | null; reason: string }[]
    notes: string[]
  }
  edits: TailoringEditWrite[]
  now: string
}

const SESSION_SELECT = `
SELECT s.*,
       (SELECT COUNT(*) FROM tailoring_edits e
         WHERE e.session_id = s.id AND e.state = 'proposed') AS proposed_count,
       (SELECT COUNT(*) FROM tailoring_edits e
         WHERE e.session_id = s.id AND e.state = 'accepted') AS accepted_count,
       (SELECT COUNT(*) FROM tailoring_edits e
         WHERE e.session_id = s.id AND e.state = 'declined') AS declined_count,
       (SELECT COUNT(*) FROM tailoring_edits e
         WHERE e.session_id = s.id AND e.state = 'ungrounded') AS ungrounded_count
  FROM tailoring_sessions s`

function countsOf(row: SessionRow): TailoringCounts {
  return {
    proposed: row.proposed_count,
    accepted: row.accepted_count,
    declined: row.declined_count,
    ungrounded: row.ungrounded_count
  }
}

function toSummary(row: SessionRow): TailoringSessionSummary {
  return tailoringSessionSummary.parse({
    id: row.id,
    jobId: row.job_id,
    baseVariantId: row.base_variant_id,
    profileHash: row.profile_hash,
    status: row.status,
    model: row.model,
    counts: countsOf(row),
    resultVariantId: row.result_variant_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })
}

function toEdit(row: EditRow) {
  return tailoringEdit.parse({
    id: row.id,
    sessionId: row.session_id,
    baseBlockId: row.base_block_id,
    kind: row.kind,
    ordinal: row.ordinal,
    originalText: row.original_text,
    proposedText: row.proposed_text,
    rationale: row.rationale,
    state: row.state,
    groundingReport: editGroundingReport.parse(JSON.parse(row.grounding_report)),
    decidedAt: row.decided_at,
    createdAt: row.created_at
  })
}

function toLetter(row: LetterRow): CoverLetter {
  const report = JSON.parse(row.grounding_report) as {
    droppedSentences?: number
    rejected?: GroundedSentence[]
  }
  return coverLetter.parse({
    id: row.id,
    jobId: row.job_id,
    sessionId: row.session_id ?? '',
    variantId: row.variant_id,
    subject: row.subject,
    body: row.body,
    model: row.model,
    sentences: JSON.parse(row.sentence_report) as GroundedSentence[],
    groundingReport: {
      droppedSentences: report.droppedSentences ?? 0,
      rejected: report.rejected ?? []
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at
  })
}

function insertEdits(
  db: Database.Database,
  sessionId: string,
  edits: readonly TailoringEditWrite[],
  now: string
): void {
  const insert = db.prepare(
    `INSERT INTO tailoring_edits
       (id, session_id, base_block_id, kind, ordinal, original_text, proposed_text,
        rationale, state, grounding_report, decided_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  )

  for (const edit of edits) {
    insert.run(
      randomUUID(),
      sessionId,
      edit.baseBlockId,
      edit.kind,
      edit.ordinal,
      edit.originalText,
      edit.proposedText,
      edit.rationale,
      edit.state,
      JSON.stringify(edit.groundingReport),
      now
    )
  }
}

export function createTailoringSession(
  db: Database.Database,
  input: TailoringSessionWrite
): string {
  db.transaction(() => {
    db.prepare(
      `INSERT INTO tailoring_sessions
         (id, job_id, base_variant_id, profile_hash, status, model, grounding_report,
          result_variant_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'draft', ?, ?, NULL, ?, ?)`
    ).run(
      input.id,
      input.jobId,
      input.baseVariantId,
      input.profileHash,
      input.model,
      JSON.stringify(input.groundingReport),
      input.now,
      input.now
    )
    insertEdits(db, input.id, input.edits, input.now)
  })()

  return input.id
}

export function replaceTailoringSession(
  db: Database.Database,
  input: TailoringSessionWrite
): string {
  db.transaction(() => {
    db.prepare('DELETE FROM tailoring_edits WHERE session_id = ?').run(input.id)
    db.prepare('DELETE FROM cover_letters WHERE session_id = ?').run(input.id)
    db.prepare(
      `UPDATE tailoring_sessions
          SET model = ?, grounding_report = ?, status = 'draft', result_variant_id = NULL,
              updated_at = ?
        WHERE id = ?`
    ).run(input.model, JSON.stringify(input.groundingReport), input.now, input.id)
    insertEdits(db, input.id, input.edits, input.now)
  })()

  return input.id
}

export function findReusableTailoringSession(
  db: Database.Database,
  jobId: string,
  baseVariantId: string,
  profileHash: string
): string | null {
  const row = db
    .prepare(
      `SELECT id FROM tailoring_sessions
        WHERE job_id = ? AND base_variant_id = ? AND profile_hash = ?
          AND status IN ('draft', 'in_review')
        ORDER BY created_at DESC, rowid DESC
        LIMIT 1`
    )
    .get(jobId, baseVariantId, profileHash) as { id: string } | undefined
  return row?.id ?? null
}

export function getTailoringSession(db: Database.Database, id: string): TailoringSession | null {
  const row = db.prepare(`${SESSION_SELECT} WHERE s.id = ?`).get(id) as SessionRow | undefined
  if (!row) return null

  const edits = db
    .prepare('SELECT * FROM tailoring_edits WHERE session_id = ? ORDER BY ordinal ASC, rowid ASC')
    .all(id) as EditRow[]
  const stored = JSON.parse(row.grounding_report) as {
    rejected?: { blockId: string | null; reason: string }[]
    notes?: string[]
  }

  return tailoringSession.parse({
    ...toSummary(row),
    edits: edits.map(toEdit),
    coverLetter: getCoverLetterForSession(db, id),
    groundingReport: {
      rejected: stored.rejected ?? [],
      notes: stored.notes ?? []
    }
  })
}

export function latestTailoringSession(
  db: Database.Database,
  jobId: string
): TailoringSessionSummary | null {
  const row = db
    .prepare(
      `${SESSION_SELECT} WHERE s.job_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 1`
    )
    .get(jobId) as SessionRow | undefined
  return row ? toSummary(row) : null
}

export function decideTailoringEdit(
  db: Database.Database,
  sessionId: string,
  editId: string,
  decision: 'accept' | 'decline' | 'reset',
  now: string
): TailoringSession | null {
  const session = getTailoringSession(db, sessionId)
  if (!session) return null
  if (session.status !== 'draft' && session.status !== 'in_review') {
    throw new Error('This tailoring session is already finalised')
  }

  const edit = session.edits.find((candidate) => candidate.id === editId)
  if (!edit) return null

  if (decision === 'accept' && edit.state !== 'proposed') {
    throw new Error('Only grounded, undecided edits can be accepted')
  }
  if (decision === 'reset' && edit.state !== 'accepted' && edit.state !== 'declined') {
    return session
  }
  if (decision === 'decline' && edit.state !== 'proposed') {
    return session
  }

  const nextState =
    decision === 'accept' ? 'accepted' : decision === 'decline' ? 'declined' : 'proposed'

  db.transaction(() => {
    db.prepare('UPDATE tailoring_edits SET state = ?, decided_at = ? WHERE id = ?').run(
      nextState,
      decision === 'reset' ? null : now,
      editId
    )

    const counts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN state = 'accepted' THEN 1 ELSE 0 END) AS accepted,
           SUM(CASE WHEN state = 'declined' THEN 1 ELSE 0 END) AS declined
         FROM tailoring_edits WHERE session_id = ?`
      )
      .get(sessionId) as { accepted: number | null; declined: number | null }
    const decided = (counts.accepted ?? 0) + (counts.declined ?? 0) > 0

    db.prepare('UPDATE tailoring_sessions SET status = ?, updated_at = ? WHERE id = ?').run(
      decided ? 'in_review' : 'draft',
      now,
      sessionId
    )
  })()

  return getTailoringSession(db, sessionId)
}

export function linkSessionVariant(
  db: Database.Database,
  sessionId: string,
  variantId: string,
  now: string
): void {
  db.prepare(
    `UPDATE tailoring_sessions
        SET result_variant_id = ?, status = 'variant_created', updated_at = ?
      WHERE id = ?`
  ).run(variantId, now, sessionId)
}

export function markSessionExported(db: Database.Database, sessionId: string, now: string): void {
  db.prepare(
    `UPDATE tailoring_sessions
        SET status = CASE WHEN status = 'variant_created' THEN 'exported' ELSE status END,
            updated_at = ?
      WHERE id = ?`
  ).run(now, sessionId)
}

export function listTailoringQueue(
  db: Database.Database,
  profileHash: string,
  limit: number
): JobWithMatch[] {
  const rows = db
    .prepare(
      `SELECT j.id AS id, COALESCE(MAX(m.score), 0) AS score
         FROM job_queue q
         JOIN jobs j ON j.id = q.job_id
         LEFT JOIN job_matches m ON m.job_id = j.id AND m.profile_hash = ?
        WHERE q.stage = 'tailor' AND q.state IN ('pending', 'running')
        GROUP BY j.id
        ORDER BY score DESC, COALESCE(j.posted_at, j.fetched_at) DESC
        LIMIT ?`
    )
    .all(profileHash, Math.min(Math.max(limit, 1), 100)) as { id: string }[]

  return rows.flatMap((row) => {
    const posting = getJob(db, row.id)
    if (!posting) return []
    return [{ posting, match: getMatch(db, row.id, profileHash) }]
  })
}

export function saveCoverLetter(
  db: Database.Database,
  input: {
    jobId: string
    sessionId: string
    variantId: string | null
    subject: string
    body: string
    model: string
    sentences: GroundedSentence[]
    droppedSentences: number
    rejected: GroundedSentence[]
    now: string
  }
): CoverLetter {
  const id = randomUUID()

  db.transaction(() => {
    db.prepare('DELETE FROM cover_letters WHERE session_id = ?').run(input.sessionId)
    db.prepare(
      `INSERT INTO cover_letters
         (id, job_id, body, model, grounding_report, created_at, session_id, variant_id,
          subject, sentence_report, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.jobId,
      input.body,
      input.model,
      JSON.stringify({
        droppedSentences: input.droppedSentences,
        rejected: input.rejected
      }),
      input.now,
      input.sessionId,
      input.variantId,
      input.subject,
      JSON.stringify(input.sentences),
      input.now
    )
  })()

  const letter = getCoverLetterForSession(db, input.sessionId)
  if (!letter) throw new Error('Cover letter was not persisted')
  return letter
}

export function getCoverLetterForSession(
  db: Database.Database,
  sessionId: string
): CoverLetter | null {
  const row = db
    .prepare('SELECT * FROM cover_letters WHERE session_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(sessionId) as LetterRow | undefined
  return row ? toLetter(row) : null
}

export type { TailoringSessionStatus }
