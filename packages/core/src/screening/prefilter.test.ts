import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobLocation, JobPosting } from '../domain/job'
import type { Profile } from '../domain/profile'
import { inferSeniority, mentionsSkill, prefilterPosting } from './prefilter'

const NOW = '2026-10-23T12:00:00.000Z'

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
    title: 'Backend Engineer',
    company: 'Acme',
    companySlug: null,
    url: `https://example.com/jobs/${randomUUID()}`,
    applyUrl: null,
    descriptionText: 'Build services in TypeScript and PostgreSQL.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-20T00:00:00.000Z',
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [location()],
    ...overrides
  }
}

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'me',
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
      timezone: null,
      seniority: 'any',
      mustHaveSkills: []
    },
    updatedAt: NOW,
    ...overrides
  }
}

function withPreferences(
  preferences: Partial<Profile['workPreferences']>,
  overrides: Partial<Profile> = {}
): Profile {
  return profile({
    ...overrides,
    workPreferences: { ...profile().workPreferences, ...preferences }
  })
}

describe('inferSeniority', () => {
  it('reads explicit levels and returns null for a bare title', () => {
    expect(inferSeniority('Senior Backend Engineer')).toBe('senior')
    expect(inferSeniority('Sr. Platform Engineer')).toBe('senior')
    expect(inferSeniority('Staff Software Engineer')).toBe('staff')
    expect(inferSeniority('Principal Architect')).toBe('principal')
    expect(inferSeniority('Director of Engineering')).toBe('director')
    expect(inferSeniority('Junior Developer')).toBe('junior')
    expect(inferSeniority('Engineering Intern')).toBe('intern')
    expect(inferSeniority('Backend Engineer')).toBeNull()
  })
})

describe('mentionsSkill', () => {
  it('matches whole skill tokens without breaking C++, C# or Node.js', () => {
    expect(mentionsSkill('We use TypeScript daily', 'typescript')).toBe(true)
    expect(mentionsSkill('Experience with C++ required', 'C++')).toBe(true)
    expect(mentionsSkill('Experience with C# required', 'C#')).toBe(true)
    expect(mentionsSkill('Node.js services', 'Node.js')).toBe(true)
    expect(mentionsSkill('We use Go and Rust', 'Go')).toBe(true)
    expect(mentionsSkill('We use Rust', 'Go')).toBe(false)
    expect(mentionsSkill('TypeScripting is not a word', 'TypeScript')).toBe(false)
    expect(mentionsSkill('We use Terraform.', 'Terraform')).toBe(true)
  })
})

describe('prefilterPosting', () => {
  it('rejects a title far outside the target seniority', () => {
    const decision = prefilterPosting(
      withPreferences({ seniority: 'senior' }),
      job({ title: 'Director of Engineering' })
    )
    expect(decision.passed).toBe(false)
    expect(decision.reason).toBe('seniority')
    expect(decision.detail).toContain('director')
  })

  it('accepts one band of seniority drift and unknown titles', () => {
    const target = withPreferences({ seniority: 'senior' })
    expect(prefilterPosting(target, job({ title: 'Staff Software Engineer' })).passed).toBe(true)
    expect(prefilterPosting(target, job({ title: 'Backend Engineer' })).passed).toBe(true)
  })

  it('rejects a posting that mentions none of the must-have skills', () => {
    const decision = prefilterPosting(
      withPreferences({ mustHaveSkills: ['Kubernetes', 'Terraform'] }),
      job({ descriptionText: 'We build with TypeScript and Postgres.' })
    )
    expect(decision.passed).toBe(false)
    expect(decision.reason).toBe('skills')
    expect(decision.detail).toContain('Kubernetes')
  })

  it('passes when any one must-have skill appears', () => {
    const decision = prefilterPosting(
      withPreferences({ mustHaveSkills: ['Kubernetes', 'Terraform'] }),
      job({ descriptionText: 'Our platform runs on Terraform.' })
    )
    expect(decision.passed).toBe(true)
  })

  it('rejects a posting whose stated hours overlap too little', () => {
    const decision = prefilterPosting(
      withPreferences({ timezone: 'Europe/Lisbon' }),
      job({
        title: 'Backend Engineer (PST)',
        descriptionText: 'You must work Pacific hours, UTC-8.'
      })
    )
    expect(decision.passed).toBe(false)
    expect(decision.reason).toBe('timezone')
  })

  it('accepts a broad US-hours posting and unknown hours', () => {
    const target = withPreferences({ timezone: 'Europe/Lisbon' })
    expect(
      prefilterPosting(target, job({ descriptionText: 'Work with our US time zones team.' })).passed
    ).toBe(true)
    expect(prefilterPosting(target, job({ descriptionText: 'No hours stated.' })).passed).toBe(true)
  })
})
