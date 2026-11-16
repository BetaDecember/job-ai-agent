import { describe, expect, it } from 'vitest'
import type { QueryTarget, SourceId } from '@job-ai/core'
import { HttpClient } from './http'
import { CONNECTOR_REGISTRY, createSources } from './registry'
import { adzunaSource } from './sources/adzuna'
import { arbeitnowSource } from './sources/arbeitnow'
import { ashbySource } from './sources/ashby'
import { greenhouseSource } from './sources/greenhouse'
import { himalayasSource } from './sources/himalayas'
import { leverSource } from './sources/lever'
import { remoteOkSource } from './sources/remoteok'
import { remotiveSource } from './sources/remotive'
import { workableSource } from './sources/workable'
import { fakeFetch, fixture, jsonResponse } from './test-support'
import type { FetchContext } from './types'

const NOW = '2026-10-23T12:00:00.000Z'

function context(): FetchContext {
  return { signal: new AbortController().signal, minIntervalMs: 0, now: () => NOW }
}

function target(source: SourceId, overrides: Partial<QueryTarget> = {}): QueryTarget {
  return {
    source,
    titles: ['Engineer'],
    titleMode: 'any',
    limit: 100,
    ...overrides
  }
}

function client(fetch: ReturnType<typeof fakeFetch>): HttpClient {
  return new HttpClient({ fetch, minIntervalMs: 0, maxConcurrency: 4 })
}

function deps(transport: ReturnType<typeof fakeFetch>) {
  return { client: client(transport), now: () => NOW }
}

describe('keyless sources', () => {
  it('maps Remote OK postings and ignores the legal preamble', async () => {
    const transport = fakeFetch(() => fixture('remoteok'))
    const source = remoteOkSource(deps(transport))
    const result = await source.fetchIndex(target('remoteok'), context())

    expect(result.postings).toHaveLength(2)
    expect(result.warnings).toEqual([])

    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'remoteok',
      sourceJobId: '1137569',
      title: 'Field Phlebotomy Supervisor Northern California',
      company: 'Getlabs',
      url: 'https://remoteOK.com/remote-jobs/remote-field-phlebotomy-supervisor-northern-california-getlabs-1137569',
      employmentType: 'full_time',
      postedAt: '2026-10-24T16:00:04.000Z',
      fetchedAt: NOW,
      descriptionText: expect.stringContaining('Getlabs')
    })
    expect(first?.locations[0]).toMatchObject({ scope: 'anywhere', workMode: 'remote' })
    expect(source.meta.attribution).toContain('Remote OK')
  })

  it('maps Remotive and does not annualise per-task pay', async () => {
    const transport = fakeFetch(() => fixture('remotive'))
    const source = remotiveSource(deps(transport))
    const result = await source.fetchIndex(target('remotive'), context())

    expect(result.postings).toHaveLength(2)
    const [first, second] = result.postings

    expect(first?.title).toBe('Software Engineer, AI Coding Tasks')
    expect(first?.salary).toEqual({ min: null, max: null, currency: null, period: null })
    expect(first?.locations[0]).toMatchObject({ scope: 'anywhere', workMode: 'remote' })

    expect(second?.salary).toEqual({ min: 170000, max: 200000, currency: 'USD', period: 'year' })
    expect(second?.locations[0]?.countryCodes).toEqual(['US', 'CA'])
    expect(second?.descriptionText).not.toContain('<p>')
  })

  it('maps Arbeitnow, keeping onsite roles onsite', async () => {
    const transport = fakeFetch(() => fixture('arbeitnow'))
    const source = arbeitnowSource(deps(transport))
    const result = await source.fetchIndex(target('arbeitnow'), context())

    expect(result.postings).toHaveLength(2)
    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'arbeitnow',
      sourceJobId: 'senior-product-manager-ii-consumer-all-genders-berlin-berlin-142695',
      company: 'hellofresh',
      employmentType: 'unspecified',
      postedAt: '2026-10-26T06:55:25.000Z'
    })
    expect(first?.descriptionText).toContain('HelloFresh')
    expect(first?.descriptionText).not.toContain('&lt;')
    expect(first?.locations[0]).toMatchObject({ scope: 'city', workMode: 'onsite' })
  })

  it('maps Himalayas salary periods and country restrictions', async () => {
    const transport = fakeFetch(() => fixture('himalayas'))
    const source = himalayasSource(deps(transport))
    const result = await source.fetchIndex(target('himalayas'), context())

    expect(result.postings).toHaveLength(2)
    const [first, second] = result.postings

    expect(first).toMatchObject({
      source: 'himalayas',
      company: 'Schema App',
      companySlug: 'schema-app',
      employmentType: 'full_time',
      salary: { min: 110000, max: 120000, currency: 'CAD', period: 'year' }
    })
    expect(first?.locations[0]).toMatchObject({
      scope: 'country',
      workMode: 'remote',
      countryCodes: ['CA']
    })

    expect(second?.salary).toEqual({ min: 20, max: 22, currency: 'USD', period: 'hour' })
    expect(second?.locations[0]?.countryCodes).toEqual(['US'])
  })

  it('indexes Greenhouse without a body and enriches from the detail endpoint', async () => {
    const transport = fakeFetch((url) =>
      url.includes('/jobs/8860302002')
        ? { content: '&lt;p&gt;Hello &amp; welcome&lt;/p&gt;' }
        : fixture('greenhouse')
    )
    const source = greenhouseSource(deps(transport))
    const result = await source.fetchIndex(target('greenhouse', { slug: 'gitlab' }), context())

    expect(result.postings).toHaveLength(2)
    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'greenhouse',
      sourceJobId: '8860302002',
      company: 'GitLab',
      companySlug: 'gitlab',
      descriptionText: null
    })
    expect(first?.locations[0]).toMatchObject({
      scope: 'country',
      workMode: 'remote',
      countryCodes: ['FR']
    })

    const enriched = await source.enrich(first!, context())
    expect(enriched.descriptionText).toBe('Hello & welcome')
    expect(enriched.enrichedAt).toBe(NOW)
    expect(transport.calls[1]?.url).toContain(
      'boards-api.greenhouse.io/v1/boards/gitlab/jobs/8860302002'
    )
  })

  it('maps Lever and falls back to the EU host on 404', async () => {
    const transport = fakeFetch((url) =>
      url.includes('api.eu.lever.co') ? fixture('lever') : jsonResponse('missing', 404)
    )
    const source = leverSource(deps(transport))
    const result = await source.fetchIndex(target('lever', { slug: 'leverdemo' }), context())

    expect(transport.calls).toHaveLength(2)
    expect(transport.calls[0]?.url).toContain('api.lever.co')
    expect(transport.calls[1]?.url).toContain('api.eu.lever.co')

    expect(result.postings).toHaveLength(2)
    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'lever',
      sourceJobId: 'ad208490-4052-4f91-a57e-433f2d1e484b',
      title: 'Customer Success Manager',
      company: 'Leverdemo',
      employmentType: 'full_time',
      salary: { min: 85000, max: 175000, currency: 'USD', period: 'year' }
    })
    expect(first?.descriptionText).toContain('Customer Success')
    expect(first?.locations[0]).toMatchObject({ workMode: 'hybrid' })
  })

  it('maps Ashby with primary and secondary locations', async () => {
    const transport = fakeFetch(() => fixture('ashby'))
    const source = ashbySource(deps(transport))
    const result = await source.fetchIndex(target('ashby', { slug: 'ramp' }), context())

    expect(result.postings).toHaveLength(2)
    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'ashby',
      title: 'Security Engineer, Cloud',
      company: 'Ramp',
      companySlug: 'ramp',
      employmentType: 'full_time',
      url: 'https://jobs.ashbyhq.com/ramp/34413f8d-26bf-4bbc-8ade-eb309a0e2245'
    })
    expect(first?.locations).toHaveLength(4)
    expect(first?.locations.map((location) => location.raw)).toEqual([
      'New York, NY (HQ)',
      'Remote (Canada)',
      'Remote (US)',
      'Miami, FL'
    ])
    expect(first?.locations.map((location) => location.workMode)).toEqual([
      'hybrid',
      'hybrid',
      'hybrid',
      'hybrid'
    ])
  })

  it('maps Workable postings from the synthetic fixture', async () => {
    const transport = fakeFetch(() => fixture('workable'))
    const source = workableSource(deps(transport))
    const result = await source.fetchIndex(target('workable', { slug: 'acme' }), context())

    expect(result.postings).toHaveLength(2)
    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'workable',
      sourceJobId: '8a9f1c2e',
      title: 'Senior Backend Engineer',
      company: 'Acme',
      employmentType: 'full_time',
      salary: { min: 90000, max: 120000, currency: 'EUR', period: 'year' }
    })
    expect(first?.descriptionText).toContain('Own the payments API')
    expect(first?.descriptionText).toContain('Postgres')
    expect(first?.locations[0]).toMatchObject({
      scope: 'country',
      workMode: 'remote',
      countryCodes: ['PT']
    })
  })

  it('treats an empty Workable board as a warning, not a failure', async () => {
    const transport = fakeFetch(() => fixture('workable-empty'))
    const source = workableSource(deps(transport))
    const result = await source.fetchIndex(target('workable', { slug: 'papernest' }), context())

    expect(result.postings).toEqual([])
    expect(result.warnings[0]).toContain('returned no jobs')
  })

  it('maps Adzuna and enriches from the redirect page', async () => {
    const transport = fakeFetch((url) =>
      url.includes('api.adzuna.com')
        ? fixture('adzuna')
        : '<html><body><main><h1>Backend Engineer</h1><p>Full role details</p></main></body></html>'
    )
    const source = adzunaSource({
      ...deps(transport),
      appId: 'test-id',
      appKey: 'test-key'
    })

    const result = await source.fetchIndex(
      target('adzuna', { countryCode: 'GB', query: 'Backend Engineer', limit: 50 }),
      context()
    )

    expect(transport.calls[0]?.url).toContain('/jobs/gb/search/1')
    expect(transport.calls[0]?.url).toContain('app_id=test-id')
    expect(transport.calls[0]?.url).toContain('what=Backend+Engineer')

    expect(result.postings).toHaveLength(2)
    const first = result.postings[0]
    expect(first).toMatchObject({
      source: 'adzuna',
      sourceJobId: '4512345678',
      title: 'Backend Engineer',
      company: 'Acme Payments',
      employmentType: 'full_time',
      salary: { min: 75000, max: 95000, currency: 'GBP', period: 'year' }
    })
    expect(first?.descriptionText).toContain('payments infrastructure')
    expect(first?.locations[0]).toMatchObject({
      scope: 'country',
      countryCodes: ['GB']
    })
    expect(result.postings[1]?.employmentType).toBe('contract')
    expect(source.meta.attribution).toBe('Jobs via Adzuna')

    const enriched = await source.enrich(first!, context())
    expect(enriched.descriptionText).toContain('Full role details')
    expect(enriched.enrichedAt).toBe(NOW)
    expect(transport.calls[1]?.url).toBe(first?.url)
  })

  it('reports a missing board slug instead of calling the network', async () => {
    for (const source of [
      greenhouseSource(deps(fakeFetch(() => ({})))),
      leverSource(deps(fakeFetch(() => ({})))),
      ashbySource(deps(fakeFetch(() => ({})))),
      workableSource(deps(fakeFetch(() => ({}))))
    ]) {
      const result = await source.fetchIndex(target(source.meta.id, { slug: undefined }), context())
      expect(result.postings).toEqual([])
      expect(result.warnings[0]).toContain('needs a board slug')
    }
  })
})

describe('registry', () => {
  it('lists every connector exactly once', () => {
    const ids = CONNECTOR_REGISTRY.map((meta) => meta.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toHaveLength(9)
    expect(CONNECTOR_REGISTRY.find((meta) => meta.id === 'adzuna')).toMatchObject({
      requiresKey: true,
      scope: 'country_scoped'
    })
  })

  it('only builds Adzuna when credentials are supplied', () => {
    const transport = fakeFetch(() => ({}))
    const without = createSources(['remoteok', 'adzuna'], { client: client(transport) })
    expect(without.map((source) => source.meta.id)).toEqual(['remoteok'])

    const withKeys = createSources(['remoteok', 'adzuna'], {
      client: client(transport),
      adzuna: { appId: 'id', appKey: 'key' }
    })
    expect(withKeys.map((source) => source.meta.id)).toEqual(['remoteok', 'adzuna'])
  })

  it('deduplicates requested sources', () => {
    const transport = fakeFetch(() => ({}))
    const sources = createSources(['remoteok', 'remoteok', 'remotive'], {
      client: client(transport)
    })
    expect(sources.map((source) => source.meta.id)).toEqual(['remoteok', 'remotive'])
  })
})
