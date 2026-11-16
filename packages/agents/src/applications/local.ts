import type { ApplicationFormField } from '@job-ai/core'
import { resolveSourceValue } from './resolve'
import type { LocalProposal, MappingSource } from './types'

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'do',
  'does',
  'for',
  'from',
  'have',
  'i',
  'if',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'please',
  'the',
  'this',
  'to',
  'we',
  'what',
  'with',
  'you',
  'your'
])

function tokens(value: string): string[] {
  return normalize(value)
    .split(' ')
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
}

function jaccard(left: readonly string[], right: readonly string[]): number {
  if (left.length === 0 || right.length === 0) return 0
  const a = new Set(left)
  const b = new Set(right)
  let intersection = 0
  for (const token of a) if (b.has(token)) intersection += 1
  return intersection / (a.size + b.size - intersection)
}

function byKey(sources: readonly MappingSource[], key: string): MappingSource | null {
  return sources.find((source) => source.key === key) ?? null
}

function fieldText(field: ApplicationFormField): string {
  return normalize(
    [field.label, field.groupLabel, field.name, field.placeholder]
      .filter((value): value is string => Boolean(value))
      .join(' ')
  )
}

function questionOf(field: ApplicationFormField): string {
  return field.groupLabel ?? field.label
}

function proposal(
  field: ApplicationFormField,
  source: MappingSource | null,
  confidence: number,
  reason: string
): LocalProposal | null {
  if (!source) return null
  const resolved = resolveSourceValue(field, source)
  return {
    sourceKey: source.key,
    provenance: source.kind === 'answer' ? 'answer_bank' : source.kind,
    sourceLabel: source.label,
    confidence: resolved.value === null ? 0 : confidence,
    reason: resolved.reason ?? reason,
    value: resolved.value
  }
}

function profileProposal(
  field: ApplicationFormField,
  text: string,
  sources: readonly MappingSource[]
): LocalProposal | null {
  const direct = (key: string, confidence: number, reason: string): LocalProposal | null =>
    proposal(field, byKey(sources, key), confidence, reason)

  if (field.fieldType === 'email') {
    const email = direct('profile.email', 0.99, 'Matched the field type and profile email')
    if (email) return email
  }

  if (field.fieldType === 'tel') {
    const phone = direct('profile.phone', 0.99, 'Matched the field type and profile phone')
    if (phone) return phone
  }

  if (/\be ?mail\b/.test(text)) {
    const email = direct('profile.email', 0.98, 'Field label asks for an email address')
    if (email) return email
  }

  if (/\b(phone|mobile|cell|telephone|tel)\b/.test(text)) {
    const phone = direct('profile.phone', 0.96, 'Field label asks for a phone number')
    if (phone) return phone
  }

  if (/\b(first|given)\s*name\b/.test(text)) {
    return direct('profile.firstName', 0.98, 'Field label asks for a first name')
  }

  if (/\b(last|family|sur)\s*name\b/.test(text)) {
    return direct('profile.lastName', 0.98, 'Field label asks for a last name')
  }

  const labelText = normalize(field.label)
  if (/\b(full|legal|candidate|your)\s*name\b/.test(text) || labelText === 'name') {
    return direct('profile.fullName', 0.98, 'Field label asks for the candidate name')
  }

  if (/\blinked\s*in\b/.test(text)) {
    const link = sources.find(
      (source) =>
        source.key.startsWith('profile.link.') &&
        `${source.label} ${source.value}`.toLowerCase().includes('linkedin')
    )
    return proposal(field, link ?? null, 0.97, 'Field label asks for a LinkedIn profile')
  }

  if (/\bgit\s*hub\b/.test(text)) {
    const link = sources.find(
      (source) =>
        source.key.startsWith('profile.link.') &&
        `${source.label} ${source.value}`.toLowerCase().includes('github')
    )
    return proposal(field, link ?? null, 0.97, 'Field label asks for a GitHub profile')
  }

  if (/\b(portfolio|personal (site|website)|website|web site)\b/.test(text)) {
    const links = sources.filter((source) => source.key.startsWith('profile.link.'))
    const preferred =
      links.find((source) => /portfolio|website|site/i.test(source.label)) ??
      links.find((source) => !/linkedin|github/i.test(`${source.label} ${source.value}`)) ??
      null
    return proposal(field, preferred, 0.9, 'Field label asks for a portfolio or website')
  }

  if (/\b(country|nation)\b/.test(text)) {
    return (
      direct('profile.country', 0.94, 'Field label asks for a country') ??
      direct('profile.countryCode', 0.9, 'Field label asks for a country code')
    )
  }

  if (/\b(city|town)\b/.test(text)) {
    return direct('profile.city', 0.95, 'Field label asks for a city')
  }

  if (/\b(location|based|residence|reside)\b/.test(text)) {
    return direct('profile.location', 0.9, 'Field label asks for a location')
  }

  if (/\b(headline|professional title|current (job )?title)\b/.test(text)) {
    return direct('profile.headline', 0.9, 'Field label asks for a headline or current title')
  }

  if (/\b(summary|about you|bio|biography|introduce yourself)\b/.test(text)) {
    return direct('profile.summary', 0.9, 'Field label asks for a professional summary')
  }

  if (field.fieldType === 'date' && /\b(today|application date)\b/.test(text)) {
    return proposal(
      field,
      byKey(sources, 'generated.today'),
      0.9,
      'Field asks for the application date'
    )
  }

  return null
}

const TAG_ALIASES: Record<string, RegExp> = {
  salary: /\b(salary|compensation|pay|remuneration)\b/,
  compensation: /\b(salary|compensation|pay|remuneration)\b/,
  authorization: /\b(authoriz\w*|work permit|right to work|eligible to work)\b/,
  sponsorship: /\b(sponsor\w*|visa)\b/,
  notice: /\b(notice|start date|availability|available|when can you start)\b/,
  relocation: /\b(relocat\w*|willing to move)\b/,
  remote: /\b(remote|hybrid|work from home)\b/,
  referral: /\b(hear about|referr\w*|how did you find)\b/,
  pronouns: /\bpronouns?\b/,
  start: /\b(start date|available|availability)\b/
}

function tagMatches(tag: string, question: string): boolean {
  const normalizedTag = normalize(tag)
  if (normalizedTag.length >= 3 && question.includes(normalizedTag)) return true
  return TAG_ALIASES[normalizedTag]?.test(question) ?? false
}

function answerMatch(
  field: ApplicationFormField,
  sources: readonly MappingSource[]
): { source: MappingSource; confidence: number; reason: string } | null {
  const question = normalize(questionOf(field))
  const fieldTokens = tokens(question)
  let best: { source: MappingSource; score: number; reason: string } | null = null

  for (const source of sources) {
    if (source.kind !== 'answer') continue
    const sourceQuestion = normalize(source.label.replace(/^Answer bank · /i, ''))
    const sourceTokens = tokens(sourceQuestion)

    let score = 0
    let reason = ''
    if (sourceQuestion === question) {
      score = 0.97
      reason = 'Field question exactly matches an answer-bank entry'
    } else if (
      sourceQuestion.length >= 4 &&
      (question.includes(sourceQuestion) || sourceQuestion.includes(question))
    ) {
      score = 0.91
      reason = 'Field question closely matches an answer-bank entry'
    } else {
      const overlap = jaccard(fieldTokens, sourceTokens)
      if (overlap >= 0.6) {
        score = 0.78 + overlap * 0.1
        reason = 'Field question overlaps an answer-bank entry'
      }
    }

    if (score === 0) {
      for (const tag of source.tags) {
        if (tag.length >= 3 && tagMatches(tag, question)) {
          score = 0.8
          reason = `Field matches the “${tag}” answer-bank tag`
          break
        }
      }
    }

    if (score > (best?.score ?? 0)) best = { source, score, reason }
  }

  return best ? { source: best.source, confidence: best.score, reason: best.reason } : null
}

export function localProposal(
  field: ApplicationFormField,
  sources: readonly MappingSource[]
): LocalProposal | null {
  const text = fieldText(field)

  if (field.fieldType === 'checkbox' || field.fieldType === 'radio') {
    const match = answerMatch(field, sources)
    if (!match) return null
    return proposal(field, match.source, match.confidence, match.reason)
  }

  const profile = profileProposal(field, text, sources)
  if (profile && profile.value !== null) return profile

  const answer = answerMatch(field, sources)
  if (answer) {
    const result = proposal(field, answer.source, answer.confidence, answer.reason)
    if (result && result.value !== null) return result
    if (result) return result
  }

  return profile
}
