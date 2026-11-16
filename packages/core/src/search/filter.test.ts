import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobLocation, JobPosting } from '../domain/job'
import type { SearchPlan } from '../domain/search-plan'
import {
  dedupePostings,
  filterPostings,
  normalizeJobUrl,
  postedWithin,
  titleMatches
} from './filter'

const NOW = '2026-10-23T12:00:00.000Z'

function location(overrides: Partial<JobLocation> = {}): JobLocation {
  return {
    raw: 'Remote (US)',
    scope: 'country',
    workMode: 'remote',
    countryCodes: ['US'],
    region: null,
    city: null,
    confidence: 0.9,
    evidence: 'US',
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
    descriptionText: null,
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-20T00:00:00.000Z',
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [location()],
    ...overrides
  }
}

function plan(overrides: Partial<SearchPlan> = {}): SearchPlan {
  return {
    titles: ['Senior Backend Engineer'],
    titleMode: 'any',
    location: { kind: 'remote_anywhere' },
    datePosted: '30d',
    sources: ['remoteok'],
    maxPerSource: 200,
    remoteOnly: true,
    ...overrides
  }
}

describe('titleMatches', () => {
  it('matches any or all titles as whole words', () => {
    expect(titleMatches('Staff Software Engineer', ['Software Engineer'], 'any')).toBe(true)
    expect(titleMatches('Staff Software Engineer', ['Senior Software Engineer'], 'any')).toBe(false)
    expect(titleMatches('Senior Backend Engineer', ['Senior Engineer'], 'any')).toBe(true)
    expect(titleMatches('Senior Backend Engineer', ['Senior Engineer', 'Backend'], 'all')).toBe(
      true
    )
    expect(titleMatches('Senior Backend Engineer', ['Senior Engineer', 'Frontend'], 'all')).toBe(
      false
    )
  })
})

describe('postedWithin', () => {
  it('keeps unknown dates and rejects stale ones', () => {
    expect(postedWithin(null, '7d', NOW)).toBe(true)
    expect(postedWithin('2026-10-20T00:00:00.000Z', '7d', NOW)).toBe(true)
    expect(postedWithin('2026-09-01T00:00:00.000Z', '7d', NOW)).toBe(false)
    expect(postedWithin('2026-01-01T00:00:00.000Z', 'any', NOW)).toBe(true)
  })
})

describe('normalizeJobUrl', () => {
  it('strips tracking parameters, www, hashes and trailing slashes', () => {
    expect(normalizeJobUrl('https://www.Example.com/jobs/42/?utm_source=x&gh_src=y#apply')).toBe(
      'example.com/jobs/42'
    )

    expect(normalizeJobUrl('https://example.com/jobs/42?team=platform')).toBe(
      'example.com/jobs/42?team=platform'
    )
  })
})

describe('dedupePostings', () => {
  it('deduplicates by normalised URL and by company + title', () => {
    const first = job({ url: 'https://example.com/jobs/1?utm_source=a' })
    const sameUrl = job({ url: 'https://www.example.com/jobs/1/' })
    const sameCompanyTitle = job({
      company: 'ACME',
      title: 'Senior  Backend Engineer',
      url: 'https://other.example.com/role'
    })

    const result = dedupePostings([first, sameUrl, sameCompanyTitle])

    expect(result.kept).toHaveLength(1)
    expect(result.kept[0]).toBe(first)
    expect(result.duplicates).toBe(2)
  })
})

describe('filterPostings', () => {
  it('keeps only compatible locations for a country scope', () => {
    const compatible = job({ locations: [location({ countryCodes: ['PT'], raw: 'Remote (PT)' })] })
    const incompatible = job({ locations: [location()] })
    const unknown = job({ locations: [] })

    const result = filterPostings(
      [incompatible, unknown, compatible],
      plan({ location: { kind: 'country', countryCode: 'PT' } }),
      NOW
    )

    expect(result.kept.map((entry) => entry.posting.id)).toEqual([compatible.id, unknown.id])
    expect(result.kept[1]?.unverified).toBe(true)
    expect(result.rejected).toEqual([{ posting: incompatible, reason: 'location' }])
  })

  it('rejects onsite-only postings when remoteOnly is set', () => {
    const onsite = job({
      locations: [
        location({
          workMode: 'onsite',
          scope: 'city',
          countryCodes: ['US'],
          city: 'Austin',
          raw: 'Austin, US'
        })
      ]
    })

    const result = filterPostings(
      [onsite],
      plan({ location: { kind: 'country', countryCode: 'US' } }),
      NOW
    )

    expect(result.kept).toHaveLength(0)
    expect(result.rejected[0]?.reason).toBe('remote')
  })

  it('applies title and date filters before location', () => {
    const wrongTitle = job({ title: 'Product Designer' })
    const stale = job({ postedAt: '2025-01-01T00:00:00.000Z' })

    const result = filterPostings([wrongTitle, stale], plan(), NOW)

    expect(result.rejected.map((entry) => entry.reason)).toEqual(['title', 'date'])
  })
})
