import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting } from '../domain/job'
import type { AnalystOutput } from '../domain/screening'
import type { Profile, ResumeBlock } from '../domain/profile'
import { evidenceIsGrounded, groundAnalystOutput } from './grounding'

const NOW = '2026-10-23T12:00:00.000Z'

function job(): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Senior Backend Engineer',
    company: 'Acme',
    url: 'https://example.com/jobs/1',
    applyUrl: null,
    companySlug: null,
    descriptionText: 'You will build payment services in TypeScript and PostgreSQL.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-20T00:00:00.000Z',
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [
      {
        raw: 'Remote (EU)',
        scope: 'region',
        workMode: 'remote',
        countryCodes: [],
        region: 'EU',
        city: null,
        confidence: 0.7,
        evidence: 'EU',
        isPrimary: true
      }
    ]
  }
}

function profile(): Profile {
  return {
    id: 'me',
    fullName: 'Ana Silva',
    email: null,
    phone: null,
    headline: 'Senior backend engineer',
    summary: 'Built payment platforms for nine years.',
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
    kind: 'bullet',
    ordinal: 0,
    text: 'Led the ledger rewrite serving 4M daily transactions.',
    meta: {}
  },
  {
    id: randomUUID(),
    variantId: randomUUID(),
    kind: 'skill',
    ordinal: 1,
    text: 'TypeScript, PostgreSQL',
    meta: {}
  }
]

function output(overrides: Partial<AnalystOutput> = {}): AnalystOutput {
  return {
    score: 82,
    rationale: 'Strong overlap on payments and TypeScript.',
    matchedSignals: [
      {
        label: 'TypeScript',
        evidence: 'build payment services in TypeScript'
      }
    ],
    missingSignals: ['Kubernetes'],
    ...overrides
  }
}

describe('evidenceIsGrounded', () => {
  it('matches exact and normalised quotes', () => {
    expect(evidenceIsGrounded('payment services in TypeScript', job().descriptionText ?? '')).toBe(
      true
    )
    expect(evidenceIsGrounded('PAYMENT   services', job().descriptionText ?? '')).toBe(true)
    expect(evidenceIsGrounded('payment services in Rust', job().descriptionText ?? '')).toBe(false)
  })

  it('accepts an explicit ellipsis only when every fragment is present', () => {
    const source = 'We build payment services in TypeScript and PostgreSQL.'
    expect(evidenceIsGrounded('payment services ... TypeScript', source)).toBe(true)
    expect(evidenceIsGrounded('payment services ... Kubernetes', source)).toBe(false)
  })

  it('rejects empty evidence', () => {
    expect(evidenceIsGrounded('', 'some source text')).toBe(false)
    expect(evidenceIsGrounded('   ', 'some source text')).toBe(false)
  })
})

describe('groundAnalystOutput', () => {
  it('keeps grounded signals and reports nothing dropped', () => {
    const result = groundAnalystOutput({
      output: output(),
      posting: job(),
      profile: profile(),
      resumeBlocks: blocks
    })

    expect(result.ok).toBe(true)
    expect(result.output?.matchedSignals).toHaveLength(1)
    expect(result.droppedMatched).toBe(0)
  })

  it('drops invented matched signals and falls back when none survive', () => {
    const result = groundAnalystOutput({
      output: output({
        matchedSignals: [{ label: 'Rust', evidence: 'ten years of Rust' }]
      }),
      posting: job(),
      profile: profile(),
      resumeBlocks: blocks
    })

    expect(result.ok).toBe(false)
    expect(result.output).toBeNull()
    expect(result.droppedMatched).toBe(1)
    expect(result.reason).toContain('no signals')
  })

  it('drops missing signals that the candidate material already evidences', () => {
    const result = groundAnalystOutput({
      output: output({
        missingSignals: ['PostgreSQL', 'Kubernetes']
      }),
      posting: job(),
      profile: profile(),
      resumeBlocks: blocks
    })

    expect(result.output?.missingSignals).toEqual(['Kubernetes'])
    expect(result.droppedMissing).toBe(1)
  })

  it('deduplicates repeated matched labels', () => {
    const result = groundAnalystOutput({
      output: output({
        matchedSignals: [
          { label: 'TypeScript', evidence: 'payment services in TypeScript' },
          { label: 'TypeScript', evidence: 'build payment services' }
        ]
      }),
      posting: job(),
      profile: profile(),
      resumeBlocks: blocks
    })

    expect(result.output?.matchedSignals).toHaveLength(1)
    expect(result.droppedMatched).toBe(1)
  })
})
