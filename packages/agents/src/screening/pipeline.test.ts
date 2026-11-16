import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting, Profile, ResumeBlock } from '@job-ai/core'
import { StructuredOutputError } from '@job-ai/llm'
import type { Analyst, AnalystInput, AnalystScore } from './analyst'
import { runScreening } from './pipeline'

const NOW = '2026-10-23T12:00:00.000Z'
const HASH = 'a'.repeat(64)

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
    descriptionText: 'Build TypeScript services on PostgreSQL. Some Kubernetes on-call.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-21T00:00:00.000Z',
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

function profile(): Profile {
  return {
    id: 'me',
    fullName: 'Ana Silva',
    email: null,
    phone: null,
    headline: 'Senior backend engineer',
    summary: 'Nine years building payment platforms.',
    city: 'Lisbon',
    countryCode: 'PT',
    links: [],
    workPreferences: {
      remoteOnly: true,
      timezone: null,
      seniority: 'senior',
      mustHaveSkills: []
    },
    updatedAt: NOW
  }
}

const blocks: ResumeBlock[] = [
  {
    id: randomUUID(),
    variantId: randomUUID(),
    kind: 'skill',
    ordinal: 0,
    text: 'TypeScript, PostgreSQL, Kafka',
    meta: {}
  }
]

function fakeAnalyst(
  respond: (input: AnalystInput) => AnalystScore | Promise<AnalystScore>
): Analyst & { calls: number } {
  const analyst = {
    label: 'mock/analyst',
    calls: 0,
    async score(input: AnalystInput) {
      analyst.calls += 1
      return respond(input)
    }
  }
  return analyst
}

function groundedScore(score = 86): AnalystScore {
  return {
    output: {
      score,
      rationale: 'The posting asks for TypeScript and the candidate has it.',
      matchedSignals: [
        { label: 'TypeScript', evidence: 'Build TypeScript services' },
        { label: 'PostgreSQL', evidence: 'Build TypeScript services on PostgreSQL' }
      ],
      missingSignals: ['Kubernetes']
    },
    model: 'mock/analyst',
    path: 'json_schema',
    usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
    latencyMs: 40
  }
}

describe('runScreening', () => {
  it('uses the analyst, grounds its signals and queues at the threshold', async () => {
    const analyst = fakeAnalyst(() => groundedScore(86))
    const job = posting()

    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [job],
      threshold: 70,
      analyst,
      now: () => NOW
    })

    expect(analyst.calls).toBe(1)
    expect(result.model).toBe(1)
    expect(result.heuristic).toBe(0)
    expect(result.queued).toBe(1)
    expect(result.promptTokens).toBe(100)
    expect(result.completionTokens).toBe(20)
    expect(result.items[0]?.match).toMatchObject({
      jobId: job.id,
      profileHash: HASH,
      score: 86,
      verdict: 'strong',
      scorer: 'model',
      model: 'mock/analyst',
      matchedSignals: ['TypeScript', 'PostgreSQL'],
      missingSignals: ['Kubernetes']
    })
    expect(result.items[0]?.queue).toBe(true)
    expect(result.items[0]?.groundingReport).toMatchObject({ droppedMatched: 0 })
  })

  it('does not queue a model score below the threshold', async () => {
    const analyst = fakeAnalyst(() => groundedScore(58))
    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting()],
      threshold: 70,
      analyst,
      now: () => NOW
    })

    expect(result.items[0]?.match.verdict).toBe('weak')
    expect(result.items[0]?.queue).toBe(false)
    expect(result.queued).toBe(0)
  })

  it('falls back to the heuristic when the analyst invents evidence', async () => {
    const analyst = fakeAnalyst(() => ({
      ...groundedScore(),
      output: {
        score: 95,
        rationale: 'Perfect fit.',
        matchedSignals: [{ label: 'Rust', evidence: 'ten years of production Rust' }],
        missingSignals: []
      }
    }))

    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting()],
      threshold: 70,
      analyst,
      now: () => NOW
    })

    const item = result.items[0]
    expect(item?.match.scorer).toBe('heuristic')
    expect(item?.match.rationale).toContain('Heuristic fallback')
    expect(item?.match.rationale).toContain('grounded')
    expect(result.heuristic).toBe(1)
    expect(result.warnings.some((warning) => warning.includes('Heuristic fallback'))).toBe(true)
  })

  it('falls back to the heuristic when the analyst throws', async () => {
    const analyst = fakeAnalyst(() => {
      throw new Error('provider unavailable')
    })

    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting()],
      threshold: 70,
      analyst,
      now: () => NOW
    })

    expect(result.items[0]?.match.scorer).toBe('heuristic')
    expect(result.items[0]?.match.rationale).toContain('provider unavailable')
    expect(result.warnings[0]).toContain('provider unavailable')
  })

  it('keeps the token usage of a model that failed structured output', async () => {
    const analyst = fakeAnalyst(() => {
      throw new StructuredOutputError(
        'The model did not return valid structured output after 2 attempts',
        { promptTokens: 300, completionTokens: 40, totalTokens: 340 },
        120,
        2
      )
    })

    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting()],
      threshold: 70,
      analyst,
      now: () => NOW
    })

    expect(result.items[0]?.match.scorer).toBe('heuristic')
    expect(result.items[0]?.usage?.promptTokens).toBe(300)
    expect(result.items[0]?.latencyMs).toBe(120)
    expect(result.items[0]?.groundingReport).toMatchObject({ failedAttempts: 2 })
    expect(result.promptTokens).toBe(300)
    expect(result.completionTokens).toBe(40)
  })

  it('uses the heuristic with disclosure when no analyst is assigned', async () => {
    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting()],
      threshold: 70,
      analyst: null,
      fallbackReason: 'No analyst model is assigned in Providers',
      now: () => NOW
    })

    const item = result.items[0]
    expect(item?.match.scorer).toBe('heuristic')
    expect(item?.match.model).toBe('heuristic')
    expect(item?.match.rationale).toContain('No analyst model is assigned in Providers')
    expect(result.model).toBe(0)
    expect(result.heuristic).toBe(1)
  })

  it('rejects pre-filter failures without calling the analyst', async () => {
    const analyst = fakeAnalyst(() => groundedScore())

    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting({ title: 'Director of Engineering' })],
      threshold: 70,
      analyst,
      now: () => NOW
    })

    const item = result.items[0]
    expect(analyst.calls).toBe(0)
    expect(item?.match.verdict).toBe('rejected')
    expect(item?.match.score).toBe(0)
    expect(item?.queue).toBe(false)
    expect(item?.match.missingSignals).toEqual([])
    expect(result.rejected).toBe(1)
    expect(result.warnings[0]).toContain('Pre-filter rejected 1 posting')
  })

  it('produces identical scores for identical input', async () => {
    const options = {
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs: [posting()],
      threshold: 70,
      analyst: null,
      now: () => NOW
    }

    const first = await runScreening(options)
    const second = await runScreening(options)
    expect(second.items[0]?.match).toEqual(first.items[0]?.match)
  })

  it('counts every item and keeps item order stable', async () => {
    const jobs = [
      posting({ title: 'Senior Backend Engineer' }),
      posting({ title: 'Director of Engineering' }),
      posting({ title: 'Backend Engineer' })
    ]
    const analyst = fakeAnalyst(() => groundedScore(72))

    const result = await runScreening({
      profile: profile(),
      resumeBlocks: blocks,
      profileHash: HASH,
      jobs,
      threshold: 70,
      analyst,
      concurrency: 2,
      now: () => NOW
    })

    expect(result.considered).toBe(3)
    expect(result.screened).toBe(3)
    expect(result.items.map((item) => item.match.jobId)).toEqual(jobs.map((job) => job.id))
    expect(result.rejected).toBe(1)
    expect(analyst.calls).toBe(2)
  })
})
