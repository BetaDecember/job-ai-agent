import { describe, expect, it } from 'vitest'
import { compilePlan, parseBoards } from './compile'
import type { SearchPlan } from '../domain/search-plan'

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

describe('compilePlan', () => {
  it('compiles a global source into one target with every title', () => {
    const compiled = compilePlan(
      plan({ titles: ['Backend Engineer', 'Platform Engineer'], sources: ['remoteok', 'remotive'] })
    )

    expect(compiled.targets).toHaveLength(2)
    expect(compiled.estimate.sources).toBe(2)
    expect(compiled.targets[0]).toMatchObject({
      source: 'remoteok',
      titles: ['Backend Engineer', 'Platform Engineer'],
      limit: 200
    })
    expect(compiled.estimate.needsConfirmation).toBe(false)
  })

  it('skips board-scoped sources without a configured board', () => {
    const compiled = compilePlan(plan({ sources: ['greenhouse', 'remoteok'] }))

    expect(compiled.targets.map((target) => target.source)).toEqual(['remoteok'])
    expect(compiled.estimate.notes.join(' ')).toContain('greenhouse was skipped')
  })

  it('emits one target per configured board', () => {
    const compiled = compilePlan(plan({ sources: ['greenhouse'] }), {
      boards: [
        { source: 'greenhouse', slug: 'stripe' },
        { source: 'greenhouse', slug: 'figma' }
      ]
    })

    expect(compiled.targets).toEqual([
      expect.objectContaining({ source: 'greenhouse', slug: 'stripe' }),
      expect.objectContaining({ source: 'greenhouse', slug: 'figma' })
    ])
  })

  it('fans a country-scoped source out per title and country', () => {
    const compiled = compilePlan(
      plan({
        titles: ['Backend Engineer', 'Data Engineer'],
        location: { kind: 'country', countryCode: 'PT' },
        sources: ['adzuna']
      })
    )

    expect(compiled.targets).toHaveLength(2)
    expect(compiled.targets.every((target) => target.countryCode === 'PT')).toBe(true)
    expect(compiled.targets.map((target) => target.query)).toEqual([
      'Backend Engineer',
      'Data Engineer'
    ])
  })

  it('expands a continent scope and asks for confirmation', () => {
    const compiled = compilePlan(
      plan({
        location: { kind: 'continent', continent: 'EU' },
        sources: ['adzuna']
      })
    )

    expect(compiled.targets.length).toBeGreaterThan(20)
    expect(compiled.estimate.needsConfirmation).toBe(true)
    expect(compiled.estimate.notes.join(' ')).toContain('fan out')
  })

  it('does not invent a country for an anywhere scope', () => {
    const compiled = compilePlan(plan({ sources: ['adzuna'] }))

    expect(compiled.targets).toHaveLength(0)
    expect(compiled.estimate.notes.join(' ')).toContain('Adzuna was skipped')
  })

  it('uses the country attached to a city scope', () => {
    const compiled = compilePlan(
      plan({
        location: { kind: 'city', city: 'Lisbon', countryCode: 'PT' },
        sources: ['adzuna']
      })
    )

    expect(compiled.targets[0]?.countryCode).toBe('PT')
  })
})

describe('parseBoards', () => {
  it('keeps valid boards, deduplicates, and drops junk', () => {
    expect(
      parseBoards([
        { source: 'greenhouse', slug: ' gitlab ' },
        { source: 'lever', slug: 'leverdemo' },
        { source: 'greenhouse', slug: 'GitLab' },
        { source: 'remoteok', slug: 'ignored' },
        { source: 'ashby', slug: 'bad slug' },
        { source: 'workable', slug: '' },
        { source: 'greenhouse' },
        null,
        'nope'
      ])
    ).toEqual([
      { source: 'greenhouse', slug: 'gitlab' },
      { source: 'lever', slug: 'leverdemo' }
    ])
  })

  it('returns no boards when the stored value is not an array', () => {
    expect(parseBoards(null)).toEqual([])
    expect(parseBoards({ source: 'greenhouse', slug: 'gitlab' })).toEqual([])
  })
})
