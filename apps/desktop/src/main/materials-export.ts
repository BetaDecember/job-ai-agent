import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'
import type { ResumeBlockKind } from '@job-ai/core'

export interface ExportResume {
  name: string
  fullName: string | null
  email: string | null
  phone: string | null
  city: string | null
  countryCode: string | null
  headline: string | null
  summary: string | null
  links: { label: string; url: string }[]
  blocks: { kind: ResumeBlockKind; text: string }[]
}

export interface ExportLetter {
  subject: string
  body: string
  date: string
  fullName: string | null
  email: string | null
  phone: string | null
  company: string
  role: string
}

type SectionKey = 'summary' | 'experience' | 'skills' | 'education' | 'certifications'

const SECTION_OF: Record<ResumeBlockKind, SectionKey> = {
  summary: 'summary',
  role: 'experience',
  bullet: 'experience',
  skill: 'skills',
  education: 'education',
  certification: 'certifications'
}

const SECTION_TITLE: Record<SectionKey, string> = {
  summary: 'Summary',
  experience: 'Experience',
  skills: 'Skills',
  education: 'Education',
  certifications: 'Certifications'
}

interface ResumeSection {
  key: SectionKey
  blocks: { kind: ResumeBlockKind; text: string }[]
}

/**
 * Blocks arrive in resume order (role, then its bullets). Grouping by kind
 * would detach every bullet from its role, so keep contiguous runs instead.
 */
export function resumeSections(blocks: ExportResume['blocks']): ResumeSection[] {
  const sections: ResumeSection[] = []
  for (const block of blocks) {
    const key = SECTION_OF[block.kind]
    const current = sections[sections.length - 1]
    if (current && current.key === key) {
      current.blocks.push(block)
    } else {
      sections.push({ key, blocks: [block] })
    }
  }
  return sections
}

function contactLine(resume: ExportResume): string {
  return [
    resume.email,
    resume.phone,
    [resume.city, resume.countryCode].filter(Boolean).join(', ') || null,
    ...resume.links.map((link) => link.url)
  ]
    .filter((value): value is string => Boolean(value && value.trim().length > 0))
    .join(' · ')
}

export async function renderResumeDocx(resume: ExportResume): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      text: resume.fullName ?? resume.name,
      heading: HeadingLevel.TITLE
    })
  ]

  const contact = contactLine(resume)
  if (contact) children.push(new Paragraph({ text: contact }))
  if (resume.headline) {
    children.push(
      new Paragraph({ children: [new TextRun({ text: resume.headline, italics: true })] })
    )
  }

  for (const section of resumeSections(resume.blocks)) {
    children.push(
      new Paragraph({
        text: SECTION_TITLE[section.key],
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 80 }
      })
    )
    for (const block of section.blocks) {
      children.push(
        new Paragraph({
          text: block.text,
          bullet: block.kind === 'bullet' || block.kind === 'skill' ? { level: 0 } : undefined,
          spacing: { after: 80 }
        })
      )
    }
  }

  if (children.length === 1 && resume.summary) {
    children.push(new Paragraph({ text: resume.summary }))
  }

  const document = new Document({
    creator: 'Job AI Agent',
    title: resume.name,
    sections: [{ properties: {}, children }]
  })
  return Packer.toBuffer(document)
}

export async function renderCoverLetterDocx(letter: ExportLetter): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ text: letter.fullName ?? 'Candidate' }),
    new Paragraph({ text: [letter.email, letter.phone].filter(Boolean).join(' · ') }),
    new Paragraph({ text: letter.date, spacing: { after: 240 } }),
    new Paragraph({
      children: [new TextRun({ text: letter.subject, bold: true })],
      spacing: { after: 240 }
    })
  ]

  for (const paragraph of letter.body.split(/\n{2,}/)) {
    const text = paragraph.trim()
    if (!text) continue
    children.push(new Paragraph({ text, spacing: { after: 160 } }))
  }

  const document = new Document({
    creator: 'Job AI Agent',
    title: letter.subject,
    sections: [{ properties: {}, children }]
  })
  return Packer.toBuffer(document)
}

function keepWinAnsi(code: number): boolean {
  return (
    code === 9 ||
    code === 10 ||
    code === 13 ||
    (code >= 32 && code <= 126) ||
    (code >= 160 && code <= 255)
  )
}

export function winAnsi(value: string): string {
  const normalized = value
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/•/g, '-')

  let output = ''
  for (const character of normalized) {
    const code = character.codePointAt(0) ?? 63
    output += keepWinAnsi(code) ? character : '?'
  }
  return output
}

interface TextWriter {
  page: PDFPage
  font: PDFFont
  bold: PDFFont
  y: number
}

const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const MARGIN = 56
const BODY_SIZE = 10.5
const LINE_HEIGHT = 15

function newPage(document: PDFDocument, regular: PDFFont, bold: PDFFont): TextWriter {
  return {
    page: document.addPage([PAGE_WIDTH, PAGE_HEIGHT]),
    font: regular,
    bold,
    y: PAGE_HEIGHT - MARGIN
  }
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = winAnsi(text).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line.length === 0 ? word : `${line} ${word}`
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate
    } else {
      if (line.length > 0) lines.push(line)
      line = word
    }
  }
  if (line.length > 0) lines.push(line)
  return lines.length > 0 ? lines : ['']
}

function ensureSpace(writer: TextWriter, document: PDFDocument, height: number): TextWriter {
  if (writer.y - height >= MARGIN) return writer
  const next = newPage(document, writer.font, writer.bold)
  return next
}

function drawParagraph(
  document: PDFDocument,
  writer: TextWriter,
  text: string,
  options: { font?: PDFFont; size?: number; gapAfter?: number; indent?: number } = {}
): TextWriter {
  const font = options.font ?? writer.font
  const size = options.size ?? BODY_SIZE
  const indent = options.indent ?? 0
  const lines = wrap(text, font, size, PAGE_WIDTH - MARGIN * 2 - indent)
  let next = writer

  for (const line of lines) {
    next = ensureSpace(next, document, LINE_HEIGHT)
    next.page.drawText(line, {
      x: MARGIN + indent,
      y: next.y,
      size,
      font
    })
    next.y -= LINE_HEIGHT
  }

  next.y -= options.gapAfter ?? 0
  return next
}

export async function renderResumePdf(resume: ExportResume): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  const regular = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  let writer = newPage(document, regular, bold)

  writer = drawParagraph(document, writer, resume.fullName ?? resume.name, {
    font: bold,
    size: 18,
    gapAfter: 4
  })

  const contact = contactLine(resume)
  if (contact) writer = drawParagraph(document, writer, contact, { size: 9, gapAfter: 6 })
  if (resume.headline) {
    writer = drawParagraph(document, writer, resume.headline, { size: 10.5, gapAfter: 10 })
  }

  for (const section of resumeSections(resume.blocks)) {
    writer = drawParagraph(document, writer, SECTION_TITLE[section.key].toUpperCase(), {
      font: bold,
      size: 9,
      gapAfter: 4
    })
    for (const block of section.blocks) {
      const prefix = block.kind === 'bullet' || block.kind === 'skill' ? '• ' : ''
      writer = drawParagraph(document, writer, `${prefix}${block.text}`, {
        indent: prefix ? 10 : 0,
        gapAfter: 3
      })
    }
    writer.y -= 6
  }

  return document.save()
}

export async function renderCoverLetterPdf(letter: ExportLetter): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  const regular = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  let writer = newPage(document, regular, bold)

  writer = drawParagraph(document, writer, letter.fullName ?? 'Candidate', {
    font: bold,
    size: 12,
    gapAfter: 2
  })
  const contact = [letter.email, letter.phone].filter(Boolean).join(' · ')
  if (contact) writer = drawParagraph(document, writer, contact, { size: 9, gapAfter: 2 })
  writer = drawParagraph(document, writer, letter.date, { size: 9, gapAfter: 18 })
  writer = drawParagraph(document, writer, letter.subject, { font: bold, size: 11, gapAfter: 16 })

  for (const paragraph of letter.body.split(/\n{2,}/)) {
    const text = paragraph.trim()
    if (!text) continue
    writer = drawParagraph(document, writer, text, { gapAfter: 10 })
  }

  return document.save()
}
