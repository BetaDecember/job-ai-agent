import { describe, expect, it } from 'vitest'
import { materialFileName, slug } from './material-names'

describe('material file names', () => {
  it('slugs company and label text', () => {
    expect(slug('Lemon.io')).toBe('Lemon-io')
    expect(slug('  ***  ')).toBe('material')
  })

  it('does not repeat the company when the label already starts with it', () => {
    expect(materialFileName('Lemon.io', 'Lemon.io DevOps 2026', 'docx')).toBe(
      'Lemon-io-DevOps-2026.docx'
    )
  })

  it('prefixes the company for generic labels', () => {
    expect(materialFileName('Lemon.io', 'cover-letter', 'pdf')).toBe('Lemon-io-cover-letter.pdf')
  })
})
