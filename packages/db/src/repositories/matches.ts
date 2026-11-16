import { createHash, randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  jobMatch,
  type JobMatch,
  type JobPosting,
  type Profile,
  type ResumeBlock,
  type SourceId
} from '@job-ai/core'
import { getJob } from './discovery'

interface MatchRow {
  job_id: string
  profile_hash: string
  score: number
  verdict: string
  rationale: string
  matched_signals: string
  missing_signals: string
  model: string
  scorer: string
  created_at: string
}

function toMatch(row: MatchRow): JobMatch {
  return jobMatch.parse({
    jobId: row.job_id,
    profileHash: row.profile_hash,
    score: row.score,
    verdict: row.verdict,
    rationale: row.rationale,
    matchedSignals: JSON.parse(row.matched_signals) as unknown,
    missingSignals: JSON.parse(row.missing_signals) as unknown,
    model: row.model,
    scorer: row.scorer,
    createdAt: row.created_at
  })
}

export interface MatchWriteOptions {
  /** Extra grounding detail stored beside the match for auditability. */
  groundingReport?: Record<string, unknown>
}

export function saveMatch(
  db: Database.Database,
  match: JobMatch,
  options: MatchWriteOptions = {}
): JobMatch {
  const parsed = jobMatch.parse(match)
  const id = randomUUID()

  db.transaction(() => {
    db.prepare('DELETE FROM job_matches WHERE job_id = ? AND profile_hash <> ?').run(
      parsed.jobId,
      parsed.profileHash
    )

    db.prepare(
      `INSERT INTO job_matches
         (id, job_id, profile_hash, score, verdict, rationale, matched_signals,
          missing_signals, model, scorer, grounding_report, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (job_id, profile_hash) DO UPDATE SET
         score = excluded.score,
         verdict = excluded.verdict,
         rationale = excluded.rationale,
         matched_signals = excluded.matched_signals,
         missing_signals = excluded.missing_signals,
         model = excluded.model,
         scorer = excluded.scorer,
         grounding_report = excluded.grounding_report,
         created_at = excluded.created_at`
    ).run(
      id,
      parsed.jobId,
      parsed.profileHash,
      parsed.score,
      parsed.verdict,
      parsed.rationale,
      JSON.stringify(parsed.matchedSignals),
      JSON.stringify(parsed.missingSignals),
      parsed.model,
      parsed.scorer,
      JSON.stringify(options.groundingReport ?? {}),
      parsed.createdAt
    )
  })()

  return parsed
}

export function getMatch(
  db: Database.Database,
  jobId: string,
  profileHash: string
): JobMatch | null {
  const row = db
    .prepare('SELECT * FROM job_matches WHERE job_id = ? AND profile_hash = ?')
    .get(jobId, profileHash) as MatchRow | undefined
  return row ? toMatch(row) : null
}

export function listMatchesForJobs(
  db: Database.Database,
  jobIds: readonly string[],
  profileHash: string
): Map<string, JobMatch> {
  const result = new Map<string, JobMatch>()
  if (jobIds.length === 0) return result

  const placeholders = jobIds.map(() => '?').join(', ')
  const rows = db
    .prepare(
      `SELECT * FROM job_matches
        WHERE profile_hash = ? AND job_id IN (${placeholders})`
    )
    .all(profileHash, ...jobIds) as MatchRow[]

  for (const row of rows) result.set(row.job_id, toMatch(row))
  return result
}

export function countMatches(db: Database.Database, profileHash: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM job_matches WHERE profile_hash = ?')
    .get(profileHash) as { count: number }
  return row.count
}

export function listUnscoredJobs(
  db: Database.Database,
  profileHash: string,
  limit: number
): JobPosting[] {
  const rows = db
    .prepare(
      `SELECT j.id AS id
         FROM jobs j
         LEFT JOIN job_matches m
           ON m.job_id = j.id AND m.profile_hash = ?
        WHERE m.id IS NULL
        ORDER BY COALESCE(j.posted_at, j.fetched_at) DESC, j.rowid DESC
        LIMIT ?`
    )
    .all(profileHash, Math.min(Math.max(limit, 1), 200)) as { id: string }[]

  return rows.map((row) => getJob(db, row.id)).filter((job): job is JobPosting => job !== null)
}

export interface JobWithMatch {
  posting: JobPosting
  match: JobMatch | null
}

export interface JobMatchListOptions {
  limit?: number
  source?: SourceId
  query?: string
  profileHash: string | null
  matchState?: 'all' | 'scored' | 'unscored'
  minScore?: number
  maxScore?: number
  sort?: 'recent' | 'score'
}

function jobMatchFilter(options: JobMatchListOptions): { where: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []

  if (options.source) {
    clauses.push('j.source = ?')
    params.push(options.source)
  }

  if (options.query) {
    clauses.push('(j.title LIKE ? OR j.company LIKE ?)')
    const term = `%${options.query}%`
    params.push(term, term)
  }

  if (options.matchState === 'scored') clauses.push('m.id IS NOT NULL')
  if (options.matchState === 'unscored') clauses.push('m.id IS NULL')
  if (options.minScore !== undefined) {
    clauses.push('m.score >= ?')
    params.push(options.minScore)
  }
  if (options.maxScore !== undefined) {
    clauses.push('m.score <= ?')
    params.push(options.maxScore)
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  }
}

function jobMatchOrder(sort: 'recent' | 'score'): string {
  if (sort === 'score') {
    return '(m.score IS NULL) ASC, m.score DESC, COALESCE(j.posted_at, j.fetched_at) DESC'
  }
  return 'COALESCE(j.posted_at, j.fetched_at) DESC, j.rowid DESC'
}

export function listJobsWithMatches(
  db: Database.Database,
  options: JobMatchListOptions
): JobWithMatch[] {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
  const { where, params } = jobMatchFilter(options)
  const rows = db
    .prepare(
      `SELECT j.id AS id
         FROM jobs j
         LEFT JOIN job_matches m
           ON m.job_id = j.id AND m.profile_hash = ?
         ${where}
        ORDER BY ${jobMatchOrder(options.sort ?? 'recent')}
        LIMIT ?`
    )
    .all(options.profileHash, ...params, limit) as { id: string }[]

  return rows.flatMap((row) => {
    const posting = getJob(db, row.id)
    if (!posting) return []
    const match = options.profileHash ? getMatch(db, row.id, options.profileHash) : null
    return [{ posting, match }]
  })
}

export function countJobsWithMatches(db: Database.Database, options: JobMatchListOptions): number {
  const { where, params } = jobMatchFilter(options)
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count
         FROM jobs j
         LEFT JOIN job_matches m
           ON m.job_id = j.id AND m.profile_hash = ?
         ${where}`
    )
    .get(options.profileHash, ...params) as { count: number }
  return row.count
}

/** Stable over profile content and the default resume, but not `updatedAt`. */
export function profileHashOf(profile: Profile, resumeBlocks: readonly ResumeBlock[]): string {
  const canonical = {
    fullName: profile.fullName,
    email: profile.email,
    phone: profile.phone,
    headline: profile.headline,
    summary: profile.summary,
    city: profile.city,
    countryCode: profile.countryCode,
    links: profile.links.map((link) => ({ label: link.label, url: link.url })),
    workPreferences: {
      remoteOnly: profile.workPreferences.remoteOnly,
      timezone: profile.workPreferences.timezone,
      seniority: profile.workPreferences.seniority,
      mustHaveSkills: [...profile.workPreferences.mustHaveSkills]
        .map((skill) => skill.trim().toLowerCase())
        .filter((skill) => skill.length > 0)
        .sort()
    },
    resume: resumeBlocks.map((block) => ({
      kind: block.kind,
      text: block.text.trim()
    }))
  }

  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

export function enqueueTailor(db: Database.Database, jobId: string, now: string): string | null {
  const existing = db
    .prepare(
      `SELECT id FROM job_queue
        WHERE job_id = ? AND stage = 'tailor' AND state IN ('pending', 'running')
        LIMIT 1`
    )
    .get(jobId) as { id: string } | undefined
  if (existing) return existing.id

  const id = randomUUID()
  db.prepare(
    `INSERT INTO job_queue (id, job_id, state, stage, attempts, created_at, updated_at)
     VALUES (?, ?, 'pending', 'tailor', 0, ?, ?)`
  ).run(id, jobId, now, now)
  return id
}

export function removeTailorQueue(db: Database.Database, jobId: string): number {
  return db
    .prepare(
      `DELETE FROM job_queue
        WHERE job_id = ? AND stage = 'tailor' AND state IN ('pending', 'running')`
    )
    .run(jobId).changes
}

/**
 * Threshold changes must take effect for matches that were already scored.
 * Re-gating never touches a score, so identical input still means identical
 * results; only the queue membership moves. Returns the gated match count.
 */
export function regateQueue(
  db: Database.Database,
  profileHash: string,
  threshold: number,
  now: string
): number {
  const bounded = Math.min(100, Math.max(0, Math.round(threshold)))

  return db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT job_id, score, verdict FROM job_matches
          WHERE profile_hash = ? AND verdict <> 'rejected' AND score >= ?`
      )
      .all(profileHash, bounded) as { job_id: string; score: number; verdict: string }[]

    const qualifying = new Set(rows.map((row) => row.job_id))
    for (const row of rows) enqueueTailor(db, row.job_id, now)

    const queued = db
      .prepare(
        `SELECT DISTINCT job_id FROM job_queue
          WHERE stage = 'tailor' AND state IN ('pending', 'running')`
      )
      .all() as { job_id: string }[]

    for (const row of queued) {
      if (!qualifying.has(row.job_id)) removeTailorQueue(db, row.job_id)
    }

    return qualifying.size
  })()
}

export interface ScreeningWrite {
  match: JobMatch
  queue: boolean
  now: string
  groundingReport?: Record<string, unknown>
}

/** One transaction keeps the match and its tailoring-queue decision in sync. */
export function applyScreeningResult(db: Database.Database, input: ScreeningWrite): JobMatch {
  return db.transaction(() => {
    const saved = saveMatch(db, input.match, { groundingReport: input.groundingReport })
    if (input.queue) enqueueTailor(db, input.match.jobId, input.now)
    else removeTailorQueue(db, input.match.jobId)
    return saved
  })()
}

/**
 * A new profile or default resume makes every prior match stale. Delete rows
 * from older hashes and remove tailoring jobs that no longer have a match.
 */
export function invalidateStaleMatches(db: Database.Database, profileHash: string): number {
  const deleted = db.prepare('DELETE FROM job_matches WHERE profile_hash <> ?').run(profileHash)
  db.prepare(
    `DELETE FROM job_queue
      WHERE stage = 'tailor' AND state IN ('pending', 'running')
        AND job_id NOT IN (SELECT job_id FROM job_matches WHERE profile_hash = ?)`
  ).run(profileHash)
  return deleted.changes
}

export function clearScreening(db: Database.Database): void {
  db.transaction(() => {
    db.prepare('DELETE FROM job_matches').run()
    db.prepare(
      "DELETE FROM job_queue WHERE stage = 'tailor' AND state IN ('pending', 'running')"
    ).run()
  })()
}
