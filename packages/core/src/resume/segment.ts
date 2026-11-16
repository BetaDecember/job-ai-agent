import {
  type ResumeBlockKind,
  type ResumeContact,
  type ResumeDraftBlock,
  type ResumeDraft
} from '../domain/profile'

interface Line {
  text: string
  start: number
  end: number
  index: number
}

type Section = 'summary' | 'experience' | 'skills' | 'education' | 'certification' | 'other'

interface Heading {
  section: Section
  inline: string | null
}

interface RoleContext {
  title: string | null
  company: string | null
}

const BULLET = /^\s*[•●▪◦‣·*]\s+/
const DASH_BULLET = /^\s*[-–—]\s+(?=\S)/
const PAGE_NUMBER = /^\s*(?:page\s+)?\d{1,3}(?:\s*(?:of|\/)\s*\d{1,3})?\s*$/i
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const URL =
  /\bhttps?:\/\/[^\s<>()"']+|\b(?:www\.)?(?:linkedin\.com|github\.com|gitlab\.com)\/[^\s<>()"']+/gi
const DATE_RANGE =
  /(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*)?(?:19|20)\d{2}\s*(?:-|–|—|to)\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*)?(?:(?:19|20)\d{2}|present|current|now)/i

const SECTION_WORDS: { section: Section; pattern: RegExp }[] = [
  {
    section: 'summary',
    pattern:
      /^(?:(?:PROFESSIONAL|CAREER|EXECUTIVE)\s+)?(?:SUMMARY|PROFILE|OBJECTIVE|ABOUT(?: ME)?|OVERVIEW)$/
  },
  {
    section: 'experience',
    pattern:
      /^(?:(?:WORK|PROFESSIONAL|RELEVANT|SELECTED)\s+)?(?:EXPERIENCE|EMPLOYMENT(?: HISTORY)?|WORK HISTORY|CAREER HISTORY)$/
  },
  {
    section: 'skills',
    pattern:
      /^(?:(?:TECHNICAL|CORE|KEY|OTHER)\s+)?(?:SKILLS|COMPETENCIES|TECHNOLOGIES|TECH STACK|EXPERTISE)$/
  },
  {
    section: 'education',
    pattern: /^(?:EDUCATION|ACADEMIC(?: BACKGROUND)?|QUALIFICATIONS)$/
  },
  {
    section: 'certification',
    pattern: /^(?:CERTIFICATIONS?|CERTIFICATES?|LICENSES?|LICENCES?|CREDENTIALS?)$/
  },
  {
    section: 'other',
    pattern:
      /^(?:(?:SELECTED|PERSONAL|SIDE)\s+)?(?:PROJECTS?|PORTFOLIO|AWARDS?|HONORS?|PUBLICATIONS?|LANGUAGES?|INTERESTS|VOLUNTEER(?: EXPERIENCE)?|REFERENCES?|ACTIVITIES)$/
  }
]

export function normalizeResumeText(raw: string): string {
  const normalized = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .filter((line) => !PAGE_NUMBER.test(line))
    .join('\n')

  return normalized.replace(/\n{3,}/g, '\n\n').trim()
}

function splitLines(text: string): Line[] {
  const lines: Line[] = []
  let start = 0

  for (const [index, line] of text.split('\n').entries()) {
    lines.push({ text: line, start, end: start + line.length, index })
    start += line.length + 1
  }

  return lines
}

function isTitleCase(value: string): boolean {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => /^[A-Z]/.test(word) || /^(and|of|the|&)$/i.test(word))
}

function matchHeading(line: string): Heading | null {
  const trimmed = line.trim()
  if (trimmed.length === 0 || trimmed.length > 48) return null

  const colon = trimmed.indexOf(':')
  const label = colon === -1 ? trimmed : trimmed.slice(0, colon)
  const inline = colon === -1 ? null : trimmed.slice(colon + 1).trim() || null

  const cleaned = label
    .replace(/[^A-Za-z &/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length === 0) return null

  const upper = cleaned.toUpperCase()
  const confident =
    cleaned === upper || colon !== -1 || (isTitleCase(cleaned) && cleaned.split(' ').length <= 4)
  if (!confident) return null

  const match = SECTION_WORDS.find((candidate) => candidate.pattern.test(upper))
  if (!match) return null

  return { section: match.section, inline }
}

function stripBullet(line: string): string | null {
  if (BULLET.test(line)) return line.replace(BULLET, '').trim()
  if (DASH_BULLET.test(line)) return line.replace(DASH_BULLET, '').trim()
  return null
}

function extractContact(text: string): ResumeContact {
  const head = text.slice(0, 2000)
  const email = EMAIL.exec(head)?.[0] ?? null

  let phone: string | null = null
  const phonePattern = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,4}){1,3}/g
  for (const candidate of head.match(phonePattern) ?? []) {
    if ((candidate.match(/\d/g) ?? []).length >= 9) {
      phone = candidate.trim()
      break
    }
  }

  const links: ResumeContact['links'] = []
  const seen = new Set<string>()

  for (const raw of head.match(URL) ?? []) {
    const trimmed = raw.replace(/[.,;)]+$/, '')
    const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`

    if (seen.has(url)) continue
    seen.add(url)

    let label = url
    if (/linkedin\.com/i.test(url)) label = 'LinkedIn'
    else if (/github\.com/i.test(url)) label = 'GitHub'
    else if (/gitlab\.com/i.test(url)) label = 'GitLab'

    links.push({ label, url })
    if (links.length >= 6) break
  }

  let name: string | null = null
  for (const line of head.split('\n').slice(0, 8)) {
    const candidate = line
      .replace(/^(?:name|full name)\s*:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim()

    if (candidate.length < 3 || candidate.length > 60) continue
    if (EMAIL.test(candidate) || /https?:|www\.|@/i.test(candidate)) continue
    if (/\d/.test(candidate) || /[|•·]/.test(candidate)) continue

    const words = candidate.split(' ')
    if (words.length < 2 || words.length > 5) continue
    if (!words.every((word) => /^[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'.-]*$/.test(word))) continue

    name = candidate
    break
  }

  const location = extractContactLocation(text)

  return { name, email, phone, ...location, links }
}

function cleanRoleText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/^[\s,|–—-]+|[\s,|–—-]+$/g, '')
    .trim()
}

function classifyRole(
  line: string
): { title: string | null; company: string | null; dates: string } | null {
  const trimmed = line.trim()
  if (trimmed.length > 140) return null

  const found = DATE_RANGE.exec(trimmed)
  if (!found) return null

  const dates = found[0]
  const withoutDates = cleanRoleText(trimmed.replace(dates, ' ').replace(/[()[\]]/g, ' '))
  if (withoutDates.length === 0) return null

  const parts = withoutDates
    .split(/\s*[|–—]\s*|\s+at\s+|\s+@\s+/i)
    .map(cleanRoleText)
    .filter(Boolean)

  if (parts.length >= 2) {
    return { title: parts[0] ?? null, company: parts.slice(1).join(' · '), dates }
  }

  const comma = withoutDates.indexOf(',')
  if (comma > 0) {
    return {
      title: cleanRoleText(withoutDates.slice(0, comma)),
      company: cleanRoleText(withoutDates.slice(comma + 1)),
      dates
    }
  }

  return { title: withoutDates, company: null, dates }
}

const TERMINAL = /[.!?;:]$/

/**
 * US/Canadian subdivision codes collide with ISO country codes (CA, DE, IN...).
 * In a contact header they almost always mean a state or province, so they are
 * not accepted as countries.
 */
const SUBDIVISION_CODES = new Set(
  'CA NY TX WA MA IL FL GA VA CO AZ NC SC PA OH MI NJ MD MN MO IN TN WI OR UT NV CT OK KY LA AL AR MS KS NE NM ID NH ME MT ND SD RI DE VT AK HI WY WV DC ON QC BC AB MB SK NS NB NL PE YT NT NU'.split(
    ' '
  )
)

let regionDisplay: Intl.DisplayNames | null | undefined
let countryNames: Map<string, string> | null = null

function displayNames(): Intl.DisplayNames | null {
  if (regionDisplay !== undefined) return regionDisplay

  try {
    regionDisplay = new Intl.DisplayNames(['en'], { type: 'region' })
  } catch {
    regionDisplay = null
  }
  return regionDisplay
}

function countryIndex(): Map<string, string> {
  if (countryNames) return countryNames

  const names = new Map<string, string>()
  const display = displayNames()

  if (display) {
    for (let first = 65; first <= 90; first += 1) {
      for (let second = 65; second <= 90; second += 1) {
        const code = String.fromCharCode(first, second)
        const label = display.of(code)
        if (!label || label === code || label === 'Unknown Region') continue
        names.set(label.toLowerCase(), code)
        names.set(label.toLowerCase().replace(/[’']/g, "'"), code)
      }
    }
  }

  const aliases: Record<string, string> = {
    usa: 'US',
    'u.s.': 'US',
    'u.s.a.': 'US',
    'united states of america': 'US',
    uk: 'GB',
    'great britain': 'GB',
    england: 'GB',
    scotland: 'GB',
    wales: 'GB',
    'czech republic': 'CZ',
    'south korea': 'KR',
    'north korea': 'KP',
    russia: 'RU',
    'ivory coast': 'CI',
    uae: 'AE',
    turkey: 'TR',
    vietnam: 'VN',
    'hong kong': 'HK',
    macau: 'MO',
    macao: 'MO'
  }

  for (const [name, code] of Object.entries(aliases)) names.set(name, code)

  countryNames = names
  return names
}

function resolveCountry(value: string): string | null {
  const cleaned = value.replace(/\.$/, '').trim()
  if (!cleaned) return null

  if (/^[A-Z]{2}$/.test(cleaned)) {
    const code = cleaned === 'UK' ? 'GB' : cleaned
    if (SUBDIVISION_CODES.has(code)) return null
    const label = displayNames()?.of(code)
    if (!label || label === code || label === 'Unknown Region') return null
    return code
  }

  return countryIndex().get(cleaned.toLowerCase().replace(/[’']/g, "'")) ?? null
}

function isCityLike(value: string): boolean {
  if (value.length < 2 || value.length > 60) return false
  if (/[\d@/\\]/.test(value)) return false
  if (!/[A-Za-zÀ-ÿ]/.test(value)) return false
  if (/^(?:remote|hybrid|onsite|on-site)$/i.test(value)) return false
  return value.split(/\s+/).length <= 5
}

function extractContactLocation(text: string): { city: string | null; countryCode: string | null } {
  let countryOnly: string | null = null

  for (const line of text.split('\n').slice(0, 10)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (matchHeading(trimmed)) break

    for (const segment of trimmed.split(/[|•·;]|\s+[–—]\s+/)) {
      const clean = segment.replace(EMAIL, ' ').replace(/\s+/g, ' ').trim()
      if (!clean) continue

      const parts = clean
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)

      if (parts.length === 0 || parts.length > 3) continue

      const code = resolveCountry(parts[parts.length - 1] ?? '')
      if (!code) continue

      const city = parts.slice(0, -1).join(', ')
      if (city && isCityLike(city)) return { city, countryCode: code }
      if (!city) countryOnly ??= code
    }
  }

  return { city: null, countryCode: countryOnly }
}

export function segmentResume(raw: string): ResumeDraft {
  const text = normalizeResumeText(raw)
  const lines = splitLines(text)
  const blocks: ResumeDraftBlock[] = []
  const warnings: string[] = []
  const ordinals = new Map<ResumeBlockKind, number>()

  let section: Section = 'other'
  let role: RoleContext | null = null
  let seenHeading = false
  const hasAnyHeading = lines.some((line) => matchHeading(line.text.trim()) !== null)

  const nextOrdinal = (kind: ResumeBlockKind) => {
    const value = ordinals.get(kind) ?? 0
    ordinals.set(kind, value + 1)
    return value
  }

  const push = (
    kind: ResumeBlockKind,
    value: string,
    meta: Record<string, unknown>,
    start: number,
    end: number,
    line: number
  ) => {
    const clean = value.replace(/\s+/g, ' ').trim()
    if (clean.length === 0) return

    blocks.push({
      id: globalThis.crypto.randomUUID(),
      kind,
      ordinal: nextOrdinal(kind),
      text: clean.slice(0, 4000),
      meta: { ...meta, evidence: { start, end, line } }
    })
  }

  const last = () => blocks[blocks.length - 1]

  const extendLast = (lineText: string, line: Line) => {
    const target = last()
    if (!target) return false

    const evidence = target.meta.evidence as
      { start: number; end: number; line: number } | undefined
    const hyphenated = /-$/.test(target.text) && /^[a-zà-ÿ]/.test(lineText.trim())

    target.text = hyphenated
      ? `${target.text}${lineText.trim()}`
      : `${target.text} ${lineText.trim()}`

    if (evidence) {
      target.meta.evidence = { start: evidence.start, end: line.end, line: evidence.line }
    }
    return true
  }

  const shouldWrap = (lineText: string): boolean => {
    const target = last()
    if (!target) return false
    if (target.kind !== 'bullet') return false
    if (TERMINAL.test(target.text)) return false

    const trimmed = lineText.trim()
    return /^[a-zà-ÿ0-9(]/.test(trimmed) || /[,&/]$/.test(target.text) || target.text.length >= 70
  }

  for (const line of lines) {
    const trimmed = line.text.trim()
    if (trimmed.length === 0) continue

    const heading = matchHeading(trimmed)
    if (!heading && hasAnyHeading && !seenHeading) continue

    if (heading) {
      seenHeading = true
      section = heading.section
      role = null
      if (heading.inline) {
        handleInline(heading, line)
      }
      continue
    }

    switch (section) {
      case 'summary': {
        const target = last()
        if (target && target.kind === 'summary') {
          extendLast(trimmed, line)
        } else {
          push('summary', trimmed, {}, line.start, line.end, line.index)
        }
        break
      }

      case 'experience': {
        const classified = classifyRole(trimmed)
        if (classified) {
          role = { title: classified.title, company: classified.company }
          const label = [classified.title, classified.company].filter(Boolean).join(' — ')
          push(
            'role',
            `${label}${classified.dates ? ` (${classified.dates})` : ''}`,
            {
              title: classified.title,
              company: classified.company,
              dates: classified.dates
            },
            line.start,
            line.end,
            line.index
          )
          break
        }

        const bullet = stripBullet(trimmed)
        if (bullet !== null) {
          push(
            'bullet',
            bullet,
            role ? { roleTitle: role.title, company: role.company } : {},
            line.start,
            line.end,
            line.index
          )
          break
        }

        if (shouldWrap(trimmed)) {
          extendLast(trimmed, line)
          break
        }

        if (trimmed.length >= 20) {
          push(
            'bullet',
            trimmed,
            role ? { roleTitle: role.title, company: role.company } : {},
            line.start,
            line.end,
            line.index
          )
        }
        break
      }

      case 'skills': {
        for (const piece of trimmed.split(/[,;|·•]|\s{2,}/)) {
          const skill = piece
            .replace(/^[•\-–—*]\s*/, '')
            .replace(/\.$/, '')
            .trim()
          if (skill.length < 1 || skill.length > 60) continue
          if (
            blocks.some(
              (block) => block.kind === 'skill' && block.text.toLowerCase() === skill.toLowerCase()
            )
          ) {
            continue
          }
          push('skill', skill, {}, line.start, line.end, line.index)
        }
        break
      }

      case 'education':
      case 'certification': {
        const kind: ResumeBlockKind = section === 'education' ? 'education' : 'certification'
        const target = last()
        const mergeable =
          target !== undefined &&
          target.kind === kind &&
          !TERMINAL.test(target.text) &&
          target.text.length < 120 &&
          !/^(?:19|20)\d{2}\b/.test(trimmed) &&
          !/^(?:B\.|M\.|Ph\.?D|MBA|Bachelor|Master|Associate|Doctor)/i.test(trimmed)

        if (mergeable) extendLast(trimmed, line)
        else push(kind, stripBullet(trimmed) ?? trimmed, {}, line.start, line.end, line.index)
        break
      }

      default: {
        push('bullet', stripBullet(trimmed) ?? trimmed, {}, line.start, line.end, line.index)
        break
      }
    }
  }

  function handleInline(heading: Heading, line: Line) {
    if (!heading.inline) return

    if (heading.section === 'skills') {
      for (const piece of heading.inline.split(/[,;|·•]/)) {
        const skill = piece.trim()
        if (skill.length === 0) continue
        push('skill', skill, {}, line.start, line.end, line.index)
      }
      return
    }

    const kind: ResumeBlockKind =
      heading.section === 'summary'
        ? 'summary'
        : heading.section === 'education'
          ? 'education'
          : heading.section === 'certification'
            ? 'certification'
            : 'bullet'

    push(kind, heading.inline, {}, line.start, line.end, line.index)
  }

  const contact = extractContact(text)

  if (text.length === 0) {
    warnings.push('No text could be extracted. Add blocks manually or try another file.')
  } else {
    if (!seenHeading) {
      warnings.push('No section headings were detected; review the block kinds before saving.')
    }
    if (!blocks.some((block) => block.kind === 'role')) {
      warnings.push('No roles were detected. Check the experience section and re-label blocks.')
    }
    if (!blocks.some((block) => block.kind === 'skill')) {
      warnings.push('No skills section was detected. Add skills manually if the resume has one.')
    }
  }

  return { text, contact, blocks, warnings }
}
