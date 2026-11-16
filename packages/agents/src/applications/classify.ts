import type { ApplicationFormField } from '@job-ai/core'
import type { FieldClassification } from './types'

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function labelsOf(field: ApplicationFormField): string {
  return normalize(
    [field.label, field.groupLabel, field.name, field.placeholder, field.helpText]
      .filter((value): value is string => Boolean(value))
      .join(' ')
  )
}

const CONSENT =
  /\b(terms|privacy|consent|eula|gdpr|marketing|subscribe|opt in|background check|drug test|signature|attest|acknowledg\w*|i agree|agree to|accept the|by checking|certify)\b/

const SENSITIVE =
  /\b(ssn|social security|national id|passport|date of birth|birth date|dob|bank account|routing number|account number|credit card|card number|cvv|tax id|taxpayer|salary history|current salary|gender|transgender|race|ethnicity|hispanic|latino|latine|veteran|disability|sexual orientation|pronouns?|age|demographic|eeo|equal employment opportunity|voluntary self identification|communities do you belong)\b/

const CAPTCHA = /\b(captcha|recaptcha|hcaptcha|turnstile|not a robot|human verification)\b/

/** Consent, legal attestations, and CAPTCHA are never filled, ever. */
export function isConsentField(field: ApplicationFormField): boolean {
  if (field.fieldType === 'checkbox' || field.fieldType === 'radio') {
    return CONSENT.test(labelsOf(field))
  }
  return false
}

export function isSensitiveField(field: ApplicationFormField): boolean {
  return SENSITIVE.test(labelsOf(field))
}

export function isCaptchaField(field: ApplicationFormField): boolean {
  return CAPTCHA.test(labelsOf(field))
}

export function classifyField(field: ApplicationFormField): FieldClassification {
  if (isCaptchaField(field)) {
    return {
      disposition: 'blocked',
      reason: 'CAPTCHA and human-verification controls are never touched'
    }
  }
  if (isConsentField(field)) {
    return {
      disposition: 'blocked',
      reason: 'Consent, terms, and legal attestations are never accepted for you'
    }
  }
  if (isSensitiveField(field)) {
    return {
      disposition: 'blocked',
      reason: 'Sensitive identifiers and voluntary demographic questions are never filled'
    }
  }
  if (field.fieldType === 'file') {
    return {
      disposition: 'manual',
      reason: 'Attach files yourself; Application Assist never reads or attaches local files'
    }
  }
  if (field.fieldType === 'unsupported') {
    return {
      disposition: 'manual',
      reason: 'This control is not a standard input and needs manual completion'
    }
  }
  return { disposition: 'mappable', reason: null }
}
