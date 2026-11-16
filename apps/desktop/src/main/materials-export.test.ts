import { describe, expect, it } from 'vitest'
import {
  renderCoverLetterDocx,
  renderCoverLetterPdf,
  renderResumeDocx,
  renderResumePdf,
  resumeSections,
  winAnsi,
  type ExportLetter,
  type ExportResume
} from './materials-export'

const resume: ExportResume = {
  name: 'Base resume',
  fullName: 'Ana Silva',
  email: 'ana@example.com',
  phone: null,
  city: 'Lisbon',
  countryCode: 'PT',
  headline: 'Senior backend engineer',
  summary: 'Backend engineer with 8 years building payment systems.',
  links: [{ label: 'GitHub', url: 'https://github.com/example' }],
  blocks: [
    { kind: 'summary', text: 'Backend engineer with 8 years building payment systems.' },
    { kind: 'role', text: 'Staff Engineer — Acme (2022–present)' },
    { kind: 'bullet', text: 'Built payment systems for European merchants.' },
    { kind: 'skill', text: 'TypeScript, PostgreSQL, Node.js' }
  ]
}

const letter: ExportLetter = {
  subject: 'Application for Staff Platform Engineer at GitLab',
  body:
    'Dear Hiring Team,\n\nI am applying for the Staff Platform Engineer role at GitLab. ' +
    'I built payment systems for European merchants.\n\nSincerely,\nAna Silva',
  date: 'November 4, 2026',
  fullName: 'Ana Silva',
  email: 'ana@example.com',
  phone: null,
  company: 'GitLab',
  role: 'Staff Platform Engineer'
}

describe('materials export', () => {
  it('renders a DOCX package for a resume', async () => {
    const buffer = await renderResumeDocx(resume)
    expect(buffer.subarray(0, 2).toString()).toBe('PK')
    expect(buffer.byteLength).toBeGreaterThan(1000)
  })

  it('renders a PDF for a resume', async () => {
    const bytes = await renderResumePdf(resume)
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe('%PDF-')
    expect(bytes.byteLength).toBeGreaterThan(1000)
  })

  it('renders a DOCX and PDF cover letter', async () => {
    const docx = await renderCoverLetterDocx(letter)
    const pdf = await renderCoverLetterPdf(letter)
    expect(docx.subarray(0, 2).toString()).toBe('PK')
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-')
  })

  it('wraps long unbroken text without throwing', async () => {
    const words = Array.from({ length: 400 }, (_, index) => `skill${index}`).join(' ')
    const bytes = await renderResumePdf({
      ...resume,
      blocks: [{ kind: 'skill', text: words }]
    })
    expect(bytes.byteLength).toBeGreaterThan(1000)
  })

  it('keeps each role with its own bullets instead of grouping by kind', () => {
    const sections = resumeSections([
      { kind: 'summary', text: 'Summary.' },
      { kind: 'role', text: 'Staff Engineer — Acme' },
      { kind: 'bullet', text: 'Built payments.' },
      { kind: 'bullet', text: 'Led migrations.' },
      { kind: 'role', text: 'Senior Engineer — Beta' },
      { kind: 'bullet', text: 'Reduced latency.' },
      { kind: 'skill', text: 'TypeScript' },
      { kind: 'education', text: 'BSc Computer Science' }
    ])

    expect(sections.map((section) => section.key)).toEqual([
      'summary',
      'experience',
      'skills',
      'education'
    ])
    expect(sections[1]?.blocks.map((block) => block.text)).toEqual([
      'Staff Engineer — Acme',
      'Built payments.',
      'Led migrations.',
      'Senior Engineer — Beta',
      'Reduced latency.'
    ])
  })

  it('maps bullets to a WinAnsi-safe marker', () => {
    expect(winAnsi('• TypeScript')).toBe('- TypeScript')
    expect(winAnsi('“quoted” — text…')).toBe('"quoted" - text...')
  })
})
