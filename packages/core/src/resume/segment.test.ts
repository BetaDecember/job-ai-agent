import { describe, expect, it } from 'vitest'
import { normalizeResumeText, segmentResume } from './segment'

const RESUME = `JANE DOE
jane.doe@example.com | +1 (415) 555-0134 | linkedin.com/in/janedoe | github.com/janedoe

PROFESSIONAL SUMMARY
Senior backend engineer with 9 years building distributed systems,
payments, and developer platforms.

TECHNICAL SKILLS
TypeScript, Go, Python
PostgreSQL · Redis · Kafka
Kubernetes, Docker, AWS

EXPERIENCE
Staff Software Engineer — Acme Corp (Mar 2021 - Present)
• Led the migration of the billing pipeline to event-driven
  architecture, cutting settlement latency by 62%.
• Mentored five engineers and owned the on-call
  rotation for payments.
Senior Backend Engineer | Globex (2017 - 2021)
- Built a multi-region API gateway handling 40k requests per second.
- Reduced cloud spend by $1.2M annually through autoscaling.

EDUCATION
B.S. Computer Science
University of California, Berkeley

CERTIFICATIONS
AWS Solutions Architect – Professional`

describe('normalizeResumeText', () => {
  it('normalizes newlines, spaces and blank runs', () => {
    const raw = 'A\r\nB\r\n\r\n\r\n\r\nC\u00a0D\u200b\n'
    expect(normalizeResumeText(raw)).toBe('A\nB\n\nC D')
  })

  it('drops page-number lines', () => {
    expect(normalizeResumeText('one\nPage 2 of 4\n2\ntwo')).toBe('one\ntwo')
  })
})

describe('segmentResume', () => {
  const draft = segmentResume(RESUME)
  const texts = (kind: string) => draft.blocks.filter((b) => b.kind === kind).map((b) => b.text)

  it('extracts contact details from the header', () => {
    expect(draft.contact.name).toBe('JANE DOE')
    expect(draft.contact.email).toBe('jane.doe@example.com')
    expect(draft.contact.phone).toBe('+1 (415) 555-0134')
    expect(draft.contact.links.map((link) => link.label)).toEqual(['LinkedIn', 'GitHub'])
    expect(draft.contact.links[0]?.url).toBe('https://linkedin.com/in/janedoe')
  })

  it('extracts a city and country from the header', () => {
    const local = segmentResume(`JORDAN AVERY
jordan.avery@example.com | +351 912 345 678 | Lisbon, Portugal

SUMMARY
Backend engineer based in Germany.`)

    expect(local.contact.city).toBe('Lisbon')
    expect(local.contact.countryCode).toBe('PT')
  })

  it('accepts a country alias but not a subdivision code', () => {
    const london = segmentResume(`JORDAN AVERY
London, UK

SUMMARY
Engineer.`)
    expect(london.contact.city).toBe('London')
    expect(london.contact.countryCode).toBe('GB')

    const sanFrancisco = segmentResume(`JORDAN AVERY
San Francisco, CA

SUMMARY
Engineer.`)
    expect(sanFrancisco.contact.city).toBeNull()
    expect(sanFrancisco.contact.countryCode).toBeNull()
  })

  it('keeps a country-only header location', () => {
    const draftOnly = segmentResume(`JORDAN AVERY
jordan.avery@example.com
Portugal

SUMMARY
Engineer.`)
    expect(draftOnly.contact.city).toBeNull()
    expect(draftOnly.contact.countryCode).toBe('PT')
  })

  it('does not turn the header into resume blocks', () => {
    expect(draft.blocks.some((block) => block.text.includes('jane.doe@example.com'))).toBe(false)
    expect(draft.blocks.some((block) => block.text === 'JANE DOE')).toBe(false)
  })

  it('merges wrapped summary lines into one block', () => {
    expect(texts('summary')).toEqual([
      'Senior backend engineer with 9 years building distributed systems, payments, and developer platforms.'
    ])
  })

  it('splits skills and de-duplicates them', () => {
    const skills = texts('skill')
    expect(skills).toContain('TypeScript')
    expect(skills).toContain('PostgreSQL')
    expect(skills).toContain('AWS')
    expect(skills).toHaveLength(9)
    expect(new Set(skills.map((skill) => skill.toLowerCase())).size).toBe(skills.length)
  })

  it('detects roles with title, company and dates', () => {
    const roles = draft.blocks.filter((block) => block.kind === 'role')
    expect(roles.map((role) => role.text)).toEqual([
      'Staff Software Engineer — Acme Corp (Mar 2021 - Present)',
      'Senior Backend Engineer — Globex (2017 - 2021)'
    ])
    expect(roles[0]?.meta).toMatchObject({
      title: 'Staff Software Engineer',
      company: 'Acme Corp',
      dates: 'Mar 2021 - Present'
    })
  })

  it('joins wrapped bullets and keeps them under their role', () => {
    const bullets = draft.blocks.filter((block) => block.kind === 'bullet')
    expect(bullets).toHaveLength(4)
    expect(bullets[0]?.text).toBe(
      'Led the migration of the billing pipeline to event-driven architecture, cutting settlement latency by 62%.'
    )
    expect(bullets[1]?.text).toBe(
      'Mentored five engineers and owned the on-call rotation for payments.'
    )
    expect(bullets[2]?.meta).toMatchObject({ company: 'Globex' })
  })

  it('merges a degree with its institution', () => {
    expect(texts('education')).toEqual(['B.S. Computer Science University of California, Berkeley'])
  })

  it('keeps certifications separate', () => {
    expect(texts('certification')).toEqual(['AWS Solutions Architect – Professional'])
  })

  it('keeps evidence spans inside the normalized text', () => {
    for (const block of draft.blocks) {
      const evidence = block.meta.evidence as { start: number; end: number; line: number }
      const slice = draft.text.slice(evidence.start, evidence.end).replace(/\s+/g, ' ')
      expect(slice.length).toBeGreaterThan(0)
      expect(slice.trim().length).toBeGreaterThan(0)
      expect(evidence.end).toBeGreaterThan(evidence.start)
    }

    const role = draft.blocks.find((block) => block.text.startsWith('Staff Software Engineer'))
    const evidence = role?.meta.evidence as { start: number; end: number }
    expect(draft.text.slice(evidence.start, evidence.end)).toContain('Staff Software Engineer')
  })

  it('supports inline skills headings', () => {
    const inline = segmentResume('SKILLS: Python, Go, Rust')
    expect(inline.blocks.map((block) => block.text)).toEqual(['Python', 'Go', 'Rust'])
  })

  it('does not mistake a sentence for a heading', () => {
    const draftWithSentence = segmentResume(
      'EXPERIENCE\nExperience with distributed systems and payments at scale.'
    )
    expect(draftWithSentence.blocks.some((block) => block.kind === 'bullet')).toBe(true)
  })

  it('falls back to bullets when there are no headings', () => {
    const flat = segmentResume('Did a thing\nDid another thing')
    expect(flat.blocks.map((block) => block.kind)).toEqual(['bullet', 'bullet'])
    expect(flat.warnings.some((warning) => warning.includes('No section headings'))).toBe(true)
  })

  it('returns a warning instead of throwing on empty input', () => {
    const empty = segmentResume('   \n\n  ')
    expect(empty.blocks).toHaveLength(0)
    expect(empty.warnings[0]).toContain('No text could be extracted')
  })

  it('warns when no roles were detected', () => {
    const noRoles = segmentResume('SUMMARY\nSome text.\nSKILLS\nGo')
    expect(noRoles.warnings.some((warning) => warning.includes('No roles'))).toBe(true)
  })
})
