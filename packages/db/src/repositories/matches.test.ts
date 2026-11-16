import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting, ProfileDraft, ResumeBlock } from '@job-ai/core'
import {
  applyScreeningResult,
  closeDatabase,
  countJobsWithMatches,
  createResumeVariant,
  enqueueTailor,
  getMatch,
  invalidateStaleMatches,
  listJobsWithMatches,
  listResumeBlocks,
  listUnscoredJobs,
  migrate,
  migrations,
  openDatabase,
  profileHashOf,
  regateQueue,
  saveJob,
  saveProfile,
  type Migration
} from '../index'

const NOW = '2026-10-23T12:00:00.000Z'
const LATER = '2026-10-24T12:00:00.000Z'

function fresh() {
  const db = openDatabase({ path: ':memory:' })
  migrate(db, migrations, { now: () => NOW })
  return db
}

function draft(overrides: Partial<ProfileDraft> = {}): ProfileDraft {
  return {
    fullName: 'Ana Silva',
    email: 'ana@example.com',
    phone: null,
    headline: 'Senior backend engineer',
    summary: null,
    city: 'Lisbon',
    countryCode: 'PT',
    links: [],
    workPreferences: {
      remoteOnly: true,
      timezone: 'Europe/Lisbon',
      seniority: 'senior',
      mustHaveSkills: ['TypeScript', 'PostgreSQL']
    },
    ...overrides
  }
}

function posting(overrides: Partial<JobPosting> = {}): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Senior Backend Engineer',
    company: 'Acme',
    companySlug: null,
    url: `https://example.com/jobs/${randomUUID()}`,
    applyUrl: null,
    descriptionText: 'TypeScript and PostgreSQL services.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-20T00:00:00.000Z',
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [
      {
        raw: 'Remote',
        scope: 'anywhere',
        workMode: 'remote',
        countryCodes: [],
        region: null,
        city: null,
        confidence: 0.6,
        evidence: 'remote',
        isPrimary: true
      }
    ],
    ...overrides
  }
}

function blocks(): ResumeBlock[] {
  return [
    {
      id: randomUUID(),
      variantId: randomUUID(),
      kind: 'skill',
      ordinal: 0,
      text: 'TypeScript, PostgreSQL, Kafka',
      meta: {}
    }
  ]
}

describe('profileHashOf', () => {
  const profile = {
    id: 'me' as const,
    fullName: 'Ana Silva',
    email: null,
    phone: null,
    headline: 'Senior backend engineer',
    summary: null,
    city: 'Lisbon',
    countryCode: 'PT',
    links: [],
    workPreferences: {
      remoteOnly: true,
      timezone: 'Europe/Lisbon' as string | null,
      seniority: 'senior' as const,
      mustHaveSkills: ['TypeScript', 'PostgreSQL']
    },
    updatedAt: NOW
  }

  it('ignores updatedAt', () => {
    const a = profileHashOf(profile, blocks())
    const b = profileHashOf({ ...profile, updatedAt: LATER }, blocks())
    expect(a).toBe(b)
  })

  it('ignores must-have skill order and case', () => {
    const a = profileHashOf(profile, blocks())
    const b = profileHashOf(
      {
        ...profile,
        workPreferences: {
          ...profile.workPreferences,
          mustHaveSkills: [' postgresql ', 'TYPESCRIPT']
        }
      },
      blocks()
    )
    expect(a).toBe(b)
  })

  it('changes when profile content or resume text changes', () => {
    const base = profileHashOf(profile, blocks())
    expect(profileHashOf({ ...profile, headline: 'Staff engineer' }, blocks())).not.toBe(base)

    const resume = blocks()
    const edited = [{ ...resume[0]!, text: 'TypeScript, PostgreSQL, Kafka, Go' }]
    expect(profileHashOf(profile, edited)).not.toBe(base)
  })

  it('produces a 64-character hex digest', () => {
    expect(profileHashOf(profile, blocks())).toMatch(/^[a-f0-9]{64}$/)
  })
})

describe('match persistence and queue gating', () => {
  it('stores a match and queues tailoring at or above the threshold', () => {
    const db = fresh()
    const saved = saveJob(db, posting())

    applyScreeningResult(db, {
      match: {
        jobId: saved.id,
        profileHash: 'a'.repeat(64),
        score: 84,
        verdict: 'strong',
        rationale: 'Strong fit.',
        matchedSignals: ['Skill: TypeScript'],
        missingSignals: [],
        model: 'mock/model',
        scorer: 'model',
        createdAt: NOW
      },
      queue: true,
      now: NOW,
      groundingReport: { droppedMatched: 0 }
    })

    expect(getMatch(db, saved.id, 'a'.repeat(64))?.score).toBe(84)

    const queued = db
      .prepare("SELECT stage, state FROM job_queue WHERE job_id = ? AND stage = 'tailor'")
      .all(saved.id) as { stage: string; state: string }[]
    expect(queued).toEqual([{ stage: 'tailor', state: 'pending' }])
    closeDatabase(db)
  })

  it('removes a pending tailoring job when a later score falls below threshold', () => {
    const db = fresh()
    const saved = saveJob(db, posting())
    const hash = 'b'.repeat(64)
    const base = {
      jobId: saved.id,
      profileHash: hash,
      verdict: 'strong' as const,
      rationale: 'Strong fit.',
      matchedSignals: ['Skill: TypeScript'],
      missingSignals: [],
      model: 'mock/model',
      scorer: 'model' as const,
      createdAt: NOW
    }

    applyScreeningResult(db, { match: { ...base, score: 84 }, queue: true, now: NOW })
    applyScreeningResult(db, { match: { ...base, score: 42 }, queue: false, now: NOW })

    const queued = db
      .prepare("SELECT id FROM job_queue WHERE job_id = ? AND stage = 'tailor'")
      .all(saved.id)
    expect(queued).toHaveLength(0)
    closeDatabase(db)
  })

  it('removes matches from an older profile hash and their tailoring jobs', () => {
    const db = fresh()
    const saved = saveJob(db, posting())
    enqueueTailor(db, saved.id, NOW)
    applyScreeningResult(db, {
      match: {
        jobId: saved.id,
        profileHash: 'c'.repeat(64),
        score: 90,
        verdict: 'strong',
        rationale: 'Strong fit.',
        matchedSignals: ['Skill: TypeScript'],
        missingSignals: [],
        model: 'mock/model',
        scorer: 'model',
        createdAt: NOW
      },
      queue: true,
      now: NOW
    })

    const deleted = invalidateStaleMatches(db, 'd'.repeat(64))

    expect(deleted).toBe(1)
    expect(getMatch(db, saved.id, 'c'.repeat(64))).toBeNull()
    expect(
      db.prepare("SELECT id FROM job_queue WHERE job_id = ? AND stage = 'tailor'").all(saved.id)
    ).toHaveLength(0)
    closeDatabase(db)
  })

  it('re-gates already-scored matches when the threshold changes', () => {
    const db = fresh()
    const first = saveJob(db, posting())
    const second = saveJob(db, posting({ sourceJobId: 'second', title: 'Platform Engineer' }))
    const hash = '9'.repeat(64)
    const match = (jobId: string, score: number) => ({
      jobId,
      profileHash: hash,
      score,
      verdict:
        score >= 80 ? ('strong' as const) : score >= 60 ? ('possible' as const) : ('weak' as const),
      rationale: 'Because.',
      matchedSignals: ['Skill: TypeScript'],
      missingSignals: [],
      model: 'heuristic',
      scorer: 'heuristic' as const,
      createdAt: NOW
    })

    applyScreeningResult(db, { match: match(first.id, 42), queue: false, now: NOW })
    applyScreeningResult(db, { match: match(second.id, 88), queue: true, now: NOW })

    expect(regateQueue(db, hash, 40, NOW)).toBe(2)
    expect(
      db.prepare("SELECT job_id FROM job_queue WHERE stage = 'tailor' ORDER BY job_id").all()
    ).toHaveLength(2)

    expect(regateQueue(db, hash, 80, NOW)).toBe(1)
    const queued = db.prepare("SELECT job_id FROM job_queue WHERE stage = 'tailor'").all() as {
      job_id: string
    }[]
    expect(queued.map((row) => row.job_id)).toEqual([second.id])
    closeDatabase(db)
  })
})

describe('match-aware listing', () => {
  function seed() {
    const db = fresh()
    const first = saveJob(db, posting({ title: 'Senior Backend Engineer', company: 'Acme' }))
    const second = saveJob(
      db,
      posting({
        title: 'Platform Engineer',
        company: 'Globex',
        postedAt: '2026-10-22T00:00:00.000Z'
      })
    )
    return { db, first: first.id, second: second.id }
  }

  function match(jobId: string, score: number, hash: string) {
    return {
      jobId,
      profileHash: hash,
      score,
      verdict:
        score >= 80 ? ('strong' as const) : score >= 60 ? ('possible' as const) : ('weak' as const),
      rationale: 'Because.',
      matchedSignals: ['Skill: TypeScript'],
      missingSignals: [],
      model: 'mock/model',
      scorer: 'model' as const,
      createdAt: NOW
    }
  }

  it('filters by scored state, score and sorts by score', () => {
    const { db, first, second } = seed()
    const hash = 'e'.repeat(64)
    applyScreeningResult(db, { match: match(first, 88, hash), queue: true, now: NOW })
    applyScreeningResult(db, { match: match(second, 64, hash), queue: false, now: NOW })

    expect(
      listJobsWithMatches(db, { profileHash: hash }).map((item) => item.posting.title)
    ).toEqual(['Platform Engineer', 'Senior Backend Engineer'])
    expect(
      listJobsWithMatches(db, { profileHash: hash, sort: 'score' }).map((item) => item.match?.score)
    ).toEqual([88, 64])
    expect(
      listJobsWithMatches(db, { profileHash: hash, minScore: 70, matchState: 'scored' }).map(
        (item) => item.posting.title
      )
    ).toEqual(['Senior Backend Engineer'])
    expect(countJobsWithMatches(db, { profileHash: hash, maxScore: 70 })).toBe(1)
    expect(listJobsWithMatches(db, { profileHash: hash, matchState: 'unscored' })).toHaveLength(0)
    closeDatabase(db)
  })

  it('shows no match when the hash is different and lists only unscored for the new hash', () => {
    const { db, first } = seed()
    applyScreeningResult(db, { match: match(first, 88, 'f'.repeat(64)), queue: true, now: NOW })

    const listed = listJobsWithMatches(db, { profileHash: 'a'.repeat(64) })
    expect(listed.every((item) => item.match === null)).toBe(true)
    expect(listUnscoredJobs(db, 'a'.repeat(64), 10)).toHaveLength(2)
    expect(listUnscoredJobs(db, 'f'.repeat(64), 10)).toHaveLength(1)
    closeDatabase(db)
  })

  it('filters by source and query alongside score state', () => {
    const { db, first } = seed()
    const hash = '1'.repeat(64)
    applyScreeningResult(db, { match: match(first, 88, hash), queue: true, now: NOW })

    expect(
      listJobsWithMatches(db, {
        profileHash: hash,
        source: 'remoteok',
        query: 'Acme',
        matchState: 'scored'
      })
    ).toHaveLength(1)
    expect(
      listJobsWithMatches(db, { profileHash: hash, query: 'Globex', matchState: 'scored' })
    ).toHaveLength(0)
    closeDatabase(db)
  })
})

describe('db-level profile and resume plumbing', () => {
  it('stores must-have skills with the profile and returns them', () => {
    const db = fresh()
    saveProfile(db, draft(), NOW)
    const stored = saveProfile(
      db,
      draft({
        workPreferences: {
          remoteOnly: false,
          timezone: null,
          seniority: 'staff',
          mustHaveSkills: ['Go', 'Kubernetes']
        }
      }),
      LATER
    )

    expect(stored.workPreferences.mustHaveSkills).toEqual(['Go', 'Kubernetes'])
    expect(stored.workPreferences.seniority).toBe('staff')
    closeDatabase(db)
  })

  it('reads the default resume blocks in ordinal order', () => {
    const db = fresh()
    const variantId = randomUUID()
    createResumeVariant(db, {
      id: variantId,
      name: 'Base',
      sourceFormat: 'manual',
      sourcePath: null,
      isDefault: true,
      now: NOW,
      blocks: [
        { id: randomUUID(), kind: 'summary', ordinal: 0, text: 'Summary', meta: {} },
        { id: randomUUID(), kind: 'skill', ordinal: 1, text: 'Go', meta: {} }
      ]
    })

    expect(listResumeBlocks(db, variantId).map((block) => block.text)).toEqual(['Summary', 'Go'])
    closeDatabase(db)
  })
})

describe('migration 004', () => {
  it('adds scorer and grounding_report to job_matches', () => {
    const db = fresh()
    const columns = db.prepare("PRAGMA table_info('job_matches')").all() as { name: string }[]
    const names = columns.map((column) => column.name)

    expect(names).toContain('scorer')
    expect(names).toContain('grounding_report')

    const ids = migrations.map((migration: Migration) => migration.id)
    expect(ids).toContain('004_screening')
    closeDatabase(db)
  })
})
