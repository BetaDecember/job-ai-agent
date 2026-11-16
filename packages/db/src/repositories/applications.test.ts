import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { ApplicationFieldWrite } from '../index'
import type { JobPosting } from '@job-ai/core'
import {
  createApplicationSession,
  decideApplicationField,
  deleteApplicationAnswer,
  getApplicationField,
  getApplicationRecordForJob,
  getApplicationSession,
  listApplicationAnswers,
  listApplicationAudit,
  listApplicationFields,
  listApplicationSessionsForJob,
  markApplicationField,
  migrate,
  migrations,
  openDatabase,
  recordApplicationAudit,
  replaceApplicationFields,
  saveApplicationAnswer,
  saveJob,
  updateApplicationSession,
  upsertApplicationRecord
} from '../index'

const NOW = '2026-11-06T12:00:00.000Z'
const LATER = '2026-11-06T12:05:00.000Z'

function posting(): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Senior DevOps Engineer',
    company: 'Lemon.io',
    companySlug: 'lemon-io',
    url: 'https://example.com/jobs/1',
    applyUrl: 'https://example.com/apply',
    descriptionText: 'Kubernetes and Terraform.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: null,
    fetchedAt: NOW,
    enrichedAt: null,
    locations: []
  }
}

function field(overrides: Partial<ApplicationFieldWrite> = {}): ApplicationFieldWrite {
  return {
    backendNodeId: 12,
    nodeId: 'ax-12',
    label: 'Email address',
    groupLabel: null,
    fieldType: 'email',
    required: true,
    options: [],
    proposedValue: 'ana@example.com',
    provenance: 'profile',
    sourceLabel: 'Profile · email',
    confidence: 0.99,
    state: 'proposed',
    reason: null,
    ...overrides
  }
}

function setup() {
  const db = openDatabase({ path: ':memory:' })
  migrate(db, migrations, { now: () => NOW })
  const source = posting()
  const saved = saveJob(db, source)
  const job = { ...source, id: saved.id }
  const session = createApplicationSession(db, {
    id: randomUUID(),
    jobId: job.id,
    url: 'https://example.com/apply',
    pageTitle: 'Apply',
    profileHash: 'hash-1',
    model: 'test/copilot',
    now: NOW
  })
  return { db, job, session }
}

describe('application sessions', () => {
  it('creates, updates, and lists sessions per job', () => {
    const { db, job, session } = setup()
    expect(getApplicationSession(db, session.id)?.status).toBe('open')

    const mapped = updateApplicationSession(
      db,
      session.id,
      {
        status: 'mapped',
        pageTitle: 'Application form',
        mapReport: {
          model: 'test/copilot',
          path: 'json_schema',
          local: 3,
          copilot: 1,
          blocked: 1,
          manual: 1,
          warnings: [],
          promptTokens: 10,
          completionTokens: 5
        }
      },
      LATER
    )
    expect(mapped?.status).toBe('mapped')
    expect(mapped?.mapReport.local).toBe(3)
    expect(listApplicationSessionsForJob(db, job.id)).toHaveLength(1)
  })
})

describe('application fields', () => {
  it('persists decisions and only fills approved fields', () => {
    const { db, session } = setup()
    const fields = replaceApplicationFields(
      db,
      session.id,
      [
        field(),
        field({
          backendNodeId: 13,
          nodeId: 'ax-13',
          label: 'I agree to the terms',
          fieldType: 'checkbox',
          proposedValue: null,
          provenance: 'none',
          sourceLabel: null,
          confidence: 0,
          state: 'blocked',
          reason: 'Consent is never accepted for you'
        })
      ],
      NOW
    )
    expect(fields).toHaveLength(2)

    const approved = decideApplicationField(db, session.id, fields[0]!.id, 'approve', LATER)
    expect(approved?.state).toBe('approved')

    expect(() =>
      markApplicationField(db, session.id, fields[1]!.id, 'filled', null, LATER)
    ).toThrow('Only an approved field can be filled')

    const filled = markApplicationField(db, session.id, fields[0]!.id, 'filled', null, LATER)
    expect(filled?.state).toBe('filled')
    expect(filled?.filledAt).toBe(LATER)

    expect(() => decideApplicationField(db, session.id, fields[0]!.id, 'reject', LATER)).toThrow(
      'already been sent to the form'
    )
  })

  it('allows reset only before a field is filled', () => {
    const { db, session } = setup()
    const [created] = replaceApplicationFields(db, session.id, [field()], NOW)
    expect(created).toBeDefined()

    decideApplicationField(db, session.id, created!.id, 'reject', NOW)
    const reset = decideApplicationField(db, session.id, created!.id, 'reset', LATER)
    expect(reset?.state).toBe('proposed')
    const approved = decideApplicationField(db, session.id, created!.id, 'approve', LATER)
    expect(approved?.state).toBe('approved')
    expect(getApplicationField(db, session.id, created!.id)?.state).toBe('approved')
  })

  it('stores an append-only audit trail', () => {
    const { db, session } = setup()
    const [created] = replaceApplicationFields(db, session.id, [field()], NOW)
    recordApplicationAudit(db, {
      sessionId: session.id,
      fieldId: created!.id,
      action: 'approved',
      detail: { label: created!.label, value: created!.proposedValue },
      now: NOW
    })
    recordApplicationAudit(db, {
      sessionId: session.id,
      action: 'fill_started',
      detail: { approved: 1 },
      now: LATER
    })

    const audit = listApplicationAudit(db, session.id)
    expect(audit).toHaveLength(2)
    expect(audit[0]?.action).toBe('approved')
    expect(audit[1]?.detail.approved).toBe(1)
    expect(listApplicationFields(db, session.id)).toHaveLength(1)
  })
})

describe('answer bank', () => {
  it('creates, updates, and deletes reusable answers', () => {
    const { db } = setup()
    const created = saveApplicationAnswer(
      db,
      { question: 'Are you authorized to work in the EU?', answer: 'Yes', tags: ['authorization'] },
      NOW
    )
    expect(listApplicationAnswers(db)).toHaveLength(1)

    const updated = saveApplicationAnswer(
      db,
      {
        question: 'Are you authorized to work in the EU?',
        answer: 'Yes, Portuguese citizen',
        tags: ['authorization']
      },
      LATER,
      created.id
    )
    expect(updated.answer).toBe('Yes, Portuguese citizen')
    expect(updated.tags).toEqual(['authorization'])
    expect(deleteApplicationAnswer(db, created.id)).toBe(true)
    expect(listApplicationAnswers(db)).toHaveLength(0)
  })
})

describe('application tracking', () => {
  it('only sets applied_at through an explicit upsert', () => {
    const { db, job } = setup()
    expect(getApplicationRecordForJob(db, job.id)).toBeNull()

    const applied = upsertApplicationRecord(db, {
      jobId: job.id,
      status: 'applied',
      appliedAt: LATER,
      now: LATER
    })
    expect(applied.status).toBe('applied')
    expect(applied.appliedAt).toBe(LATER)

    const noted = upsertApplicationRecord(db, {
      jobId: job.id,
      status: 'interviewing',
      notes: 'Recruiter call booked.',
      now: '2026-11-07T09:00:00.000Z'
    })
    expect(noted.appliedAt).toBe(LATER)
    expect(noted.notes).toBe('Recruiter call booked.')
  })
})
