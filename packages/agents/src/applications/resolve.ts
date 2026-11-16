import type { ApplicationFormField, ApplicationOption } from '@job-ai/core'
import type { MappingSource } from './types'

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function yesNo(value: string): 'yes' | 'no' | null {
  const text = normalize(value)
  if (/^(yes|y|true|authorized|eligible)\b/.test(text)) return 'yes'
  if (/^(no|n|false|not authorized|not eligible)\b/.test(text)) return 'no'
  return null
}

function same(option: ApplicationOption, candidate: string): boolean {
  const normalized = normalize(candidate)
  if (normalized === '') return false
  return normalize(option.label) === normalized || normalize(option.value) === normalized
}

function contains(option: ApplicationOption, candidate: string): boolean {
  const normalized = normalize(candidate)
  if (normalized.length < 3) return false
  const label = normalize(option.label)
  const value = normalize(option.value)
  return (
    label === normalized ||
    value === normalized ||
    (label.length >= 3 && (label.includes(normalized) || normalized.includes(label))) ||
    (value.length >= 3 && (value.includes(normalized) || normalized.includes(value)))
  )
}

export function matchOption(
  options: readonly ApplicationOption[],
  source: MappingSource
): ApplicationOption | null {
  const candidates = [source.value, ...source.alternates].filter((value) => value.trim() !== '')
  for (const candidate of candidates) {
    const exact = options.find((option) => same(option, candidate))
    if (exact) return exact
  }
  for (const candidate of candidates) {
    const partial = options.find((option) => contains(option, candidate))
    if (partial) return partial
  }

  const answer = yesNo(source.value)
  if (answer) {
    const choice = options.find((option) => yesNo(option.label) === answer)
    if (choice) return choice
  }

  return null
}

export interface ResolvedValue {
  value: string | null
  reason: string | null
}

function empty(reason: string): ResolvedValue {
  return { value: null, reason }
}

export function resolveSourceValue(
  field: ApplicationFormField,
  source: MappingSource
): ResolvedValue {
  const raw = source.value.trim()
  if (raw === '') return empty('The source value is empty')

  if (field.maxLength !== null && field.maxLength > 0 && raw.length > field.maxLength) {
    return empty(`The value is ${raw.length} characters; the field allows ${field.maxLength}`)
  }

  if (field.fieldType === 'select') {
    const option = matchOption(field.options, source)
    return option ? { value: option.label, reason: null } : empty(`No option matches “${raw}”`)
  }

  if (field.fieldType === 'radio') {
    const option = { value: field.label, label: field.label }
    if (same(option, raw) || matchOption([option], source)) {
      return { value: field.label, reason: null }
    }

    const answer = yesNo(raw)
    if (answer) {
      const optionAnswer = yesNo(field.label)
      if (optionAnswer === answer) return { value: field.label, reason: null }
    }

    return empty(`The answer does not select the “${field.label}” option`)
  }

  if (field.fieldType === 'checkbox') {
    const answer = yesNo(raw)
    if (answer === 'yes') return { value: field.label || 'Yes', reason: null }
    if (answer === 'no') return empty('The answer is no; leave this box unchecked')
    return empty('A checkbox needs an explicit yes or no answer-bank entry')
  }

  if (field.fieldType === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)
      ? { value: raw, reason: null }
      : empty('The source is not an email address')
  }

  if (field.fieldType === 'url') {
    return /^https?:\/\/\S+$/i.test(raw)
      ? { value: raw, reason: null }
      : empty('The source is not a URL')
  }

  if (field.fieldType === 'date') {
    return /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? { value: raw, reason: null }
      : empty('Dates are not inferred from free text')
  }

  if (field.fieldType === 'number') {
    return /^-?\d+(\.\d+)?$/.test(raw)
      ? { value: raw, reason: null }
      : empty('The source is not a plain number')
  }

  return { value: raw, reason: null }
}
