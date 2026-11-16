import { describe, expect, it } from 'vitest'
import { matchesScope, parseLocation } from './location'

describe('parseLocation', () => {
  it('reports no signal as unknown rather than anywhere', () => {
    const parsed = parseLocation('')
    expect(parsed.scope).toBe('unknown')
    expect(parsed.workMode).toBe('unspecified')
    expect(parsed.confidence).toBe(0)
  })

  it('treats a bare remote string as anywhere with low confidence', () => {
    const parsed = parseLocation('Remote')
    expect(parsed.scope).toBe('anywhere')
    expect(parsed.workMode).toBe('remote')
    expect(parsed.confidence).toBeLessThan(0.7)
  })

  it('reads an explicit worldwide statement as anywhere with high confidence', () => {
    const parsed = parseLocation('Worldwide')
    expect(parsed.scope).toBe('anywhere')
    expect(parsed.confidence).toBeGreaterThan(0.9)
  })

  it('narrows a parenthesised country code to one country', () => {
    const parsed = parseLocation('Remote (US)')
    expect(parsed.scope).toBe('country')
    expect(parsed.countries).toEqual(['US'])
    expect(parsed.workMode).toBe('remote')
  })

  it('reads a mixed name and code list inside one parenthesis', () => {
    const parsed = parseLocation('Remote (Canada, US)')
    expect(parsed.scope).toBe('country')
    expect(parsed.countries).toEqual(['CA', 'US'])
  })

  it('reads a region restriction', () => {
    const parsed = parseLocation('Remote - EMEA')
    expect(parsed.scope).toBe('region')
    expect(parsed.region).toBe('EMEA')
  })

  it('does not mistake the word "eu" for a country', () => {
    const parsed = parseLocation('Remote (EU)')
    expect(parsed.scope).toBe('region')
    expect(parsed.region).toBe('EU')
    expect(parsed.countries).toEqual([])
  })

  it('trusts a qualified two-letter code', () => {
    const parsed = parseLocation('US only')
    expect(parsed.scope).toBe('country')
    expect(parsed.countries).toEqual(['US'])
  })

  it('maps the non-ISO code UK to GB', () => {
    const parsed = parseLocation('UK based')
    expect(parsed.scope).toBe('country')
    expect(parsed.countries).toEqual(['GB'])
  })

  it('detects hybrid work and keeps the city', () => {
    const parsed = parseLocation('Hybrid — Berlin')
    expect(parsed.workMode).toBe('hybrid')
    expect(parsed.scope).toBe('city')
  })

  it('does not treat an ordinary city listing as remote', () => {
    const parsed = parseLocation('San Francisco, CA')
    expect(parsed.scope).toBe('city')
    expect(parsed.workMode).toBe('onsite')
  })

  it('reads a named country without a remote keyword as an onsite restriction', () => {
    const parsed = parseLocation('Berlin, Germany')
    expect(parsed.scope).toBe('country')
    expect(parsed.countries).toEqual(['DE'])
    expect(parsed.workMode).toBe('onsite')
  })

  it('does not match the word "in" as India', () => {
    const parsed = parseLocation('Remote')
    expect(parsed.countries).toEqual([])
  })

  it('preserves the evidence substring that drove the verdict', () => {
    const parsed = parseLocation('Remote (Canada)')
    expect(parsed.evidence?.toLowerCase()).toContain('canada')
  })
})

describe('matchesScope', () => {
  it('rejects a country-restricted posting for an anywhere scope', () => {
    const parsed = parseLocation('Remote (US)')
    expect(matchesScope(parsed, { kind: 'remote_anywhere' })).toBe('incompatible')
  })

  it('accepts an unrestricted posting for a country scope', () => {
    const parsed = parseLocation('Worldwide')
    expect(matchesScope(parsed, { kind: 'country', countryCode: 'DE' })).toBe('compatible')
  })

  it('accepts a matching country and rejects a different one', () => {
    const parsed = parseLocation('Remote (Canada)')
    expect(matchesScope(parsed, { kind: 'country', countryCode: 'CA' })).toBe('compatible')
    expect(matchesScope(parsed, { kind: 'country', countryCode: 'US' })).toBe('incompatible')
  })

  it('marks silence as unknown, not compatible', () => {
    const parsed = parseLocation('')
    expect(matchesScope(parsed, { kind: 'remote_anywhere' })).toBe('unknown')
  })

  it('resolves a region against a continent scope', () => {
    const parsed = parseLocation('Remote - EMEA')
    expect(matchesScope(parsed, { kind: 'continent', continent: 'EU' })).toBe('compatible')
  })

  it('resolves a concrete country against a continent scope', () => {
    const parsed = parseLocation('Remote (DE)')
    expect(matchesScope(parsed, { kind: 'continent', continent: 'EU' })).toBe('compatible')
    expect(matchesScope(parsed, { kind: 'continent', continent: 'NA' })).toBe('incompatible')
  })

  it('accepts a multi-country posting when one of them matches', () => {
    const parsed = parseLocation('Remote (Canada, US)')
    expect(matchesScope(parsed, { kind: 'country', countryCode: 'US' })).toBe('compatible')
  })
})
