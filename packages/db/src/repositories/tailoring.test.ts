import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting, ProfileDraft } from '@job-ai/core'
import {
  closeDatabase,
  createResumeVariant,
  createTailoringSession,
  decideTailoringEdit,
  enqueueTailor,
  findReusableTailoringSession,
  getCoverLetterForSession,
  getTailoringSession,
  latestTailoringSession,
  linkSessionVariant,
  listTailoringQueue,
  markSessionExported,
  migrate,
  migrations,
  openDatabase,
  replaceTailoringSession,
  saveCoverLetter,
  saveJob,
  saveMatch,
  saveProfile,
  type TailoringSessionWrite
} from '../index'

const NOW = '2026-11-04T12:00:00.000Z'
const LATER = '2026-11-04T12:05:00.000Z'

function draft(): ProfileDraft {
  return {
    fullName: 'Ana Silva',
    email: 'ana@example.com',
    phone: null,
    headline: 'Senior backend engineer',
    summary: 'Backend engineer with 8 years building payment systems.',
    city: 'Lisbon',
    countryCode: 'PT',
    links: [],
    workPreferences: {
      remoteOnly: true,
      timezone: 'Europe/Lisbon',
      seniority: 'senior',
      mustHaveSkills: []
    }
  }
}

function posting(): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Staff Platform Engineer',
    company: 'GitLab',
    companySlug: 'gitlab',
    url: 'https://example.com/jobs/1',
    applyUrl: null,
    descriptionText: 'Build a global CI platform with TypeScript and PostgreSQL.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: null,
    fetchedAt: NOW,
    enrichedAt: null,
    locations: []
  }
}

function setup() {
  const db = openDatabase({ path: ':memory:' })
  migrate(db, migrations, { now: () => NOW })
  const profile = saveProfile(db, draft(), NOW)
  const blockId = randomUUID()
  const secondBlockId = randomUUID()
  const variant = createResumeVariant(db, {
    id: randomUUID(),
    name: 'Base resume',
    sourceFormat: 'manual',
    sourcePath: null,
    isDefault: true,
    now: NOW,
    blocks: [
      {
        id: blockId,
        kind: 'bullet',
        ordinal: 1,
        text: 'Built payment systems for European merchants.',
        meta: {}
      },
      {
        id: secondBlockId,
        kind: 'summary',
        ordinal: 0,
        text: 'Backend engineer focused on payments.',
        meta: {}
      }
    ]
  })
  const source = posting()
  const saved = saveJob(db, source)
  const job = { ...source, id: saved.id }
  saveMatch(
    db,
    {
      jobId: job.id,
      profileHash: 'hash-1',
      score: 88,
      verdict: 'strong',
      rationale: 'Strong evidence.',
      matchedSignals: ['TypeScript'],
      missingSignals: [],
      model: 'test',
      scorer: 'heuristic',
      createdAt: NOW
    },
    {}
  )
  enqueueTailor(db, job.id, NOW)

  return { db, job, variant, blockId, secondBlockId, profile }
}

function sessionWrite(
  jobId: string,
  variantId: string,
  blockId: string,
  secondBlockId: string,
  overrides: Partial<TailoringSessionWrite> = {}
): TailoringSessionWrite {
  return {
    id: randomUUID(),
    jobId,
    baseVariantId: variantId,
    profileHash: 'hash-1',
    model: 'test/tailor',
    groundingReport: { rejected: [], notes: ['Tightened one bullet.'] },
    now: NOW,
    edits: [
      {
        baseBlockId: blockId,
        kind: 'bullet',
        ordinal: 1,
        originalText: 'Built payment systems for European merchants.',
        proposedText: 'Built payment platforms for European merchants.',
        rationale: 'Matches the platform emphasis.',
        state: 'proposed',
        groundingReport: {
          sentences: [
            {
              text: 'Built payment platforms for European merchants.',
              evidence: ['Built payment systems for European merchants.'],
              grounded: true,
              reason: null
            }
          ],
          droppedEvidence: 0
        }
      },
      {
        baseBlockId: secondBlockId,
        kind: 'summary',
        ordinal: 0,
        originalText: 'Backend engineer focused on payments.',
        proposedText: 'Led a team of 20.',
        rationale: 'Invented.',
        state: 'ungrounded',
        groundingReport: {
          sentences: [
            {
              text: 'Led a team of 20.',
              evidence: [],
              grounded: false,
              reason: 'no evidence was supplied'
            }
          ],
          droppedEvidence: 0
        }
      }
    ],
    ...overrides
  }
}

describe('tailoring persistence', () => {
  it('applies the tailoring migration', () => {
    const { db } = setup()
    const applied = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tailoring_sessions'"
      )
      .get()
    expect(applied).toBeDefined()
    closeDatabase(db)
  })

  it('stores a session with grounded and ungrounded edits and reports counts', () => {
    const { db, job, variant, blockId, secondBlockId } = setup()
    const input = sessionWrite(job.id, variant.id, blockId, secondBlockId)
    createTailoringSession(db, input)

    const session = getTailoringSession(db, input.id)
    expect(session).not.toBeNull()
    expect(session?.counts).toEqual({
      proposed: 1,
      accepted: 0,
      declined: 0,
      ungrounded: 1
    })
    expect(session?.groundingReport.notes).toEqual(['Tightened one bullet.'])
    expect(session?.edits.find((edit) => edit.state === 'proposed')).toBeDefined()
    expect(session?.edits.find((edit) => edit.state === 'ungrounded')).toBeDefined()

    const summary = latestTailoringSession(db, job.id)
    expect(summary?.id).toBe(input.id)
    closeDatabase(db)
  })

  it('finds a reusable draft and replaces its edits and letter', () => {
    const { db, job, variant, blockId, secondBlockId } = setup()
    const input = sessionWrite(job.id, variant.id, blockId, secondBlockId)
    createTailoringSession(db, input)
    expect(findReusableTailoringSession(db, job.id, variant.id, 'hash-1')).toBe(input.id)

    saveCoverLetter(db, {
      jobId: job.id,
      sessionId: input.id,
      variantId: null,
      subject: 'Application',
      body: 'Body',
      model: 'test/writer',
      sentences: [],
      droppedSentences: 0,
      rejected: [],
      now: NOW
    })
    expect(getCoverLetterForSession(db, input.id)).not.toBeNull()

    replaceTailoringSession(db, {
      ...input,
      model: 'test/tailor-2',
      edits: [input.edits[0]!],
      now: LATER
    })

    const session = getTailoringSession(db, input.id)
    expect(session?.edits).toHaveLength(1)
    expect(session?.model).toBe('test/tailor-2')
    expect(session?.coverLetter).toBeNull()
    expect(session?.counts.ungrounded).toBe(0)
    closeDatabase(db)
  })

  it('accepts, declines and resets edits while enforcing grounding', () => {
    const { db, job, variant, blockId, secondBlockId } = setup()
    const input = sessionWrite(job.id, variant.id, blockId, secondBlockId)
    createTailoringSession(db, input)

    const first = getTailoringSession(db, input.id)!
    const grounded = first.edits.find((edit) => edit.state === 'proposed')!
    const ungrounded = first.edits.find((edit) => edit.state === 'ungrounded')!

    expect(() => decideTailoringEdit(db, input.id, ungrounded.id, 'accept', LATER)).toThrow(
      /grounded/i
    )

    const accepted = decideTailoringEdit(db, input.id, grounded.id, 'accept', LATER)!
    expect(accepted.status).toBe('in_review')
    expect(accepted.counts.accepted).toBe(1)

    const reset = decideTailoringEdit(db, input.id, grounded.id, 'reset', LATER)!
    expect(reset.status).toBe('draft')
    expect(reset.counts.accepted).toBe(0)

    const declined = decideTailoringEdit(db, input.id, grounded.id, 'decline', LATER)!
    expect(declined.status).toBe('in_review')
    expect(declined.counts.declined).toBe(1)
    closeDatabase(db)
  })

  it('links a result variant, stores a cover letter, and marks the session exported', () => {
    const { db, job, variant, blockId, secondBlockId } = setup()
    const input = sessionWrite(job.id, variant.id, blockId, secondBlockId)
    createTailoringSession(db, input)

    const created = createResumeVariant(db, {
      id: randomUUID(),
      name: 'Tailored resume',
      sourceFormat: 'generated',
      sourcePath: null,
      isDefault: false,
      now: LATER,
      blocks: [
        {
          id: randomUUID(),
          kind: 'bullet',
          ordinal: 1,
          text: 'Built payment platforms for European merchants.',
          meta: {}
        }
      ]
    })

    linkSessionVariant(db, input.id, created.id, LATER)
    const letter = saveCoverLetter(db, {
      jobId: job.id,
      sessionId: input.id,
      variantId: created.id,
      subject: 'Application for Staff Platform Engineer at GitLab',
      body: 'Dear Hiring Team,\n\nI build payment platforms.\n\nSincerely,\nAna Silva',
      model: 'test/writer',
      sentences: [
        {
          text: 'I build payment platforms.',
          evidence: ['Built payment systems for European merchants.'],
          grounded: true,
          reason: null
        }
      ],
      droppedSentences: 1,
      rejected: [
        {
          text: 'I led a team of 20.',
          evidence: [],
          grounded: false,
          reason: 'no evidence was supplied'
        }
      ],
      now: LATER
    })

    expect(letter.subject).toContain('GitLab')
    expect(letter.groundingReport.droppedSentences).toBe(1)
    expect(letter.sentences).toHaveLength(1)

    markSessionExported(db, input.id, LATER)
    const session = getTailoringSession(db, input.id)!
    expect(session.status).toBe('exported')
    expect(session.resultVariantId).toBe(created.id)
    expect(session.coverLetter?.variantId).toBe(created.id)
    closeDatabase(db)
  })

  it('lists only queued jobs and attaches the latest session summary', () => {
    const { db, job, variant, blockId, secondBlockId } = setup()
    const input = sessionWrite(job.id, variant.id, blockId, secondBlockId)
    createTailoringSession(db, input)

    const queue = listTailoringQueue(db, 'hash-1', 10)
    expect(queue).toHaveLength(1)
    expect(queue[0]?.posting.id).toBe(job.id)
    expect(queue[0]?.match?.score).toBe(88)
    expect(latestTailoringSession(db, job.id)?.id).toBe(input.id)
    closeDatabase(db)
  })
})
