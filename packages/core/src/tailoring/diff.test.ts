import { describe, expect, it } from 'vitest'
import { diffSummary, diffWords } from './diff'

describe('diffWords', () => {
  it('marks unchanged text as equal', () => {
    expect(diffWords('built payment systems', 'built payment systems')).toEqual([
      { kind: 'equal', text: 'built payment systems' }
    ])
  })

  it('shows inserted and deleted words', () => {
    const segments = diffWords('built payment systems', 'built reliable payment systems')
    expect(segments).toContainEqual({ kind: 'insert', text: 'reliable ' })
    expect(diffSummary(segments)).toEqual({ added: 1, removed: 0, changed: true })
  })

  it('handles replacement without losing words', () => {
    const segments = diffWords('senior backend engineer', 'staff platform engineer')
    const rebuilt = segments
      .filter((segment) => segment.kind !== 'delete')
      .map((segment) => segment.text)
      .join('')
    expect(rebuilt).toBe('staff platform engineer')
    expect(diffSummary(segments).changed).toBe(true)
  })

  it('reports no change for empty diffs', () => {
    expect(diffSummary(diffWords('', ''))).toEqual({
      added: 0,
      removed: 0,
      changed: false
    })
  })
})
