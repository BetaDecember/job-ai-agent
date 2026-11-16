import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobLocation, JobPosting } from '../domain/job'
import type { Profile, ResumeBlock } from '../domain/profile'
import { heuristicMatch } from './heuristic'

const NOW = '2026-10-23T12:00:00.000Z'
const HASH = 'a'.repeat(64)

function location(overrides: Partial<JobLocation> = {}): JobLocation {
  return {
    raw: 'Remote',
    scope: 'anywhere',
    workMode: 'remote',
    countryCodes: [],
    region: null,
    city: null,
    confidence: 0.6,
    evidence: 'remote',
    isPrimary: true,
    ...overrides
  }
}

function job(overrides: Partial<JobPosting> = {}): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Senior Backend Engineer',
    company: 'Acme',
    companySlug: null,
    url: `https://example.com/jobs/${randomUUID()}`,
    applyUrl: null,
    descriptionText: 'We run TypeScript services on PostgreSQL and Kafka.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-21T00:00:00.000Z',
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [location()],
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
      timezone: 'Europe/Lisbon',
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
    kind: 'role',
    ordinal: 0,
    text: 'Staff Software Engineer — Northwind Payments',
    meta: {}
  },
  {
    id: randomUUID(),
    variantId: randomUUID(),
    kind: 'skill',
    ordinal: 1,
    text: 'TypeScript, PostgreSQL, Kafka, Kubernetes',
    meta: {}
  }
]

describe('heuristicMatch', () => {
  it('produces the same match for identical input', () => {
    const posting = job()
    const input = {
      profile: profile(),
      resumeBlocks: blocks,
      posting,
      profileHash: HASH,
      createdAt: NOW
    }

    const first = heuristicMatch(input)
    const second = heuristicMatch(input)
    expect(second).toEqual(first)
  })

  it('is deterministic across a fresh profile object with the same content', () => {
    const posting = job()
    const a = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting,
      profileHash: HASH,
      createdAt: NOW
    })
    const b = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting: { ...posting },
      profileHash: HASH,
      createdAt: NOW
    })
    expect(a.score).toBe(b.score)
    expect(a.rationale).toBe(b.rationale)
    expect(a.verdict).toBe(b.verdict)
  })

  it('returns a bounded score with a rationale, signals and heuristic disclosure', () => {
    const match = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting: job(),
      profileHash: HASH,
      createdAt: NOW
    })

    expect(match.score).toBeGreaterThanOrEqual(0)
    expect(match.score).toBeLessThanOrEqual(100)
    expect(match.score).toBeGreaterThanOrEqual(60)
    expect(match.scorer).toBe('heuristic')
    expect(match.model).toBe('heuristic')
    expect(match.profileHash).toBe(HASH)
    expect(match.verdict).toBe(scoreVerdict(match.score))
    expect(match.rationale).toContain('Heuristic score')
    expect(match.matchedSignals.length).toBeGreaterThan(0)
  })

  it('never leaves a match without at least one signal', () => {
    const match = heuristicMatch({
      profile: profile(),
      resumeBlocks: [],
      posting: job({
        title: 'Marine Biologist',
        company: 'Oceanic',
        descriptionText: null,
        locations: []
      }),
      profileHash: HASH,
      createdAt: NOW
    })

    expect(match.matchedSignals.length).toBeGreaterThan(0)
    expect(match.score).toBeGreaterThanOrEqual(0)
  })

  it('scores a skill match above an unrelated posting', () => {
    const relevant = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting: job(),
      profileHash: HASH,
      createdAt: NOW
    })
    const unrelated = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting: job({
        title: 'Marine Biologist',
        company: 'Oceanic',
        descriptionText: 'Field research and sample collection.'
      }),
      profileHash: HASH,
      createdAt: NOW
    })

    expect(relevant.score).toBeGreaterThan(unrelated.score)
  })

  it('penalises an on-site role when remote-only is set', () => {
    const remote = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting: job(),
      profileHash: HASH,
      createdAt: NOW
    })
    const onsite = heuristicMatch({
      profile: profile(),
      resumeBlocks: blocks,
      posting: job({
        locations: [location({ raw: 'Lisbon, Portugal', scope: 'city', workMode: 'onsite' })]
      }),
      profileHash: HASH,
      createdAt: NOW
    })

    expect(remote.score).toBeGreaterThan(onsite.score)
  })
})

function scoreVerdict(score: number): 'strong' | 'possible' | 'weak' {
  if (score >= 80) return 'strong'
  if (score >= 60) return 'possible'
  return 'weak'
}
