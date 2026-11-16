import { createHash, randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { JobLocation, JobPosting, SourceId } from '@job-ai/core'

export interface JobRow {
  id: string
  source: string
  source_job_id: string
  title: string
  company: string
  company_slug: string | null
  url: string
  apply_url: string | null
  description_text: string | null
  description_html: string | null
  employment_type: string
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  salary_period: string | null
  posted_at: string | null
  fetched_at: string
  enriched_at: string | null
  content_hash: string | null
}

interface LocationRow {
  raw: string
  scope: string
  work_mode: string
  country_code: string | null
  region: string | null
  city: string | null
  confidence: number
  evidence: string | null
  is_primary: number
}

export function hashOf(value: string | null): string | null {
  if (!value) return null
  return createHash('sha256').update(value).digest('hex')
}

function locationsFor(db: Database.Database, jobId: string): JobLocation[] {
  const rows = db
    .prepare(
      `SELECT raw, scope, work_mode, country_code, region, city, confidence, evidence, is_primary
       FROM job_locations WHERE job_id = ? ORDER BY is_primary DESC, rowid`
    )
    .all(jobId) as LocationRow[]

  return rows.map((row) => ({
    raw: row.raw,
    scope: row.scope as JobLocation['scope'],
    workMode: row.work_mode as JobLocation['workMode'],
    countryCodes: row.country_code ? [row.country_code] : [],
    region: row.region,
    city: row.city,
    confidence: row.confidence,
    evidence: row.evidence,
    isPrimary: row.is_primary === 1
  }))
}

export function postingFromRow(db: Database.Database, row: JobRow): JobPosting {
  return {
    id: row.id,
    source: row.source as JobPosting['source'],
    sourceJobId: row.source_job_id,
    title: row.title,
    company: row.company,
    companySlug: row.company_slug,
    url: row.url,
    applyUrl: row.apply_url,
    descriptionText: row.description_text,
    employmentType: row.employment_type as JobPosting['employmentType'],
    salary: {
      min: row.salary_min,
      max: row.salary_max,
      currency: row.salary_currency,
      period: row.salary_period as JobPosting['salary']['period']
    },
    postedAt: row.posted_at,
    fetchedAt: row.fetched_at,
    enrichedAt: row.enriched_at,
    locations: locationsFor(db, row.id)
  }
}

function replaceLocations(db: Database.Database, jobId: string, locations: JobLocation[]): void {
  db.prepare('DELETE FROM job_locations WHERE job_id = ?').run(jobId)
  const insert = db.prepare(
    `INSERT OR REPLACE INTO job_locations
       (job_id, raw, scope, work_mode, country_code, region, city, confidence, evidence, is_primary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )

  locations.forEach((location, index) => {
    insert.run(
      jobId,
      location.raw,
      location.scope,
      location.workMode,
      location.countryCodes[0] ?? null,
      location.region,
      location.city,
      location.confidence,
      location.evidence,
      location.isPrimary || index === 0 ? 1 : 0
    )
  })
}

export function saveJob(
  db: Database.Database,
  posting: JobPosting
): { id: string; inserted: boolean; enrichedAt: string | null } {
  const existing = db
    .prepare('SELECT id, enriched_at FROM jobs WHERE source = ? AND source_job_id = ?')
    .get(posting.source, posting.sourceJobId) as
    { id: string; enriched_at: string | null } | undefined

  const id = existing?.id ?? randomUUID()
  const enrichedAt = posting.enrichedAt ?? existing?.enriched_at ?? null
  const contentHash = hashOf(posting.descriptionText)

  const write = db.transaction(() => {
    if (existing) {
      db.prepare(
        `UPDATE jobs SET
           title = ?, company = ?, company_slug = ?, url = ?, apply_url = ?,
           description_text = COALESCE(?, description_text),
           employment_type = ?, salary_min = ?, salary_max = ?, salary_currency = ?,
           salary_period = ?, posted_at = ?, fetched_at = ?, enriched_at = ?,
           content_hash = COALESCE(?, content_hash)
         WHERE id = ?`
      ).run(
        posting.title,
        posting.company,
        posting.companySlug,
        posting.url,
        posting.applyUrl,
        posting.descriptionText,
        posting.employmentType,
        posting.salary.min,
        posting.salary.max,
        posting.salary.currency,
        posting.salary.period,
        posting.postedAt,
        posting.fetchedAt,
        enrichedAt,
        contentHash,
        id
      )
    } else {
      db.prepare(
        `INSERT INTO jobs
           (id, source, source_job_id, title, company, company_slug, url, apply_url,
            description_text, employment_type, salary_min, salary_max, salary_currency,
            salary_period, posted_at, fetched_at, enriched_at, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        posting.source,
        posting.sourceJobId,
        posting.title,
        posting.company,
        posting.companySlug,
        posting.url,
        posting.applyUrl,
        posting.descriptionText,
        posting.employmentType,
        posting.salary.min,
        posting.salary.max,
        posting.salary.currency,
        posting.salary.period,
        posting.postedAt,
        posting.fetchedAt,
        enrichedAt,
        contentHash
      )
    }

    replaceLocations(db, id, posting.locations)
  })

  write()

  return { id, inserted: existing === undefined, enrichedAt }
}

export function getJob(db: Database.Database, id: string): JobPosting | null {
  const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined
  return row ? postingFromRow(db, row) : null
}

export interface JobListOptions {
  limit?: number
  source?: SourceId
  query?: string
}

function jobFilter(options: JobListOptions): { where: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []

  if (options.source) {
    clauses.push('source = ?')
    params.push(options.source)
  }

  if (options.query) {
    clauses.push('(title LIKE ? OR company LIKE ?)')
    const term = `%${options.query}%`
    params.push(term, term)
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  }
}

export function listJobs(db: Database.Database, options: JobListOptions = {}): JobPosting[] {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
  const { where, params } = jobFilter(options)
  const rows = db
    .prepare(
      `SELECT * FROM jobs ${where}
       ORDER BY COALESCE(posted_at, fetched_at) DESC
       LIMIT ?`
    )
    .all(...params, limit) as JobRow[]

  return rows.map((row) => postingFromRow(db, row))
}

export function countJobs(db: Database.Database, options: JobListOptions = {}): number {
  const { where, params } = jobFilter(options)
  const row = db.prepare(`SELECT COUNT(*) AS count FROM jobs ${where}`).get(...params) as {
    count: number
  }
  return row.count
}
