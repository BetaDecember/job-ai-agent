import { describe, expect, it } from 'vitest'
import type {
  ApplicationAnswer,
  ApplicationFormField,
  ApplicationOption,
  JobPosting,
  Profile
} from '@job-ai/core'
import { classifyField } from './classify'
import type { Copilot } from './copilot'
import { localProposal } from './local'
import { runApplicationMapping } from './pipeline'
import { buildMappingSources } from './sources'

const NOW = '2026-11-06T12:00:00.000Z'

function profile(): Profile {
  return {
    id: 'me',
    fullName: 'Jordan Avery',
    email: 'jordan.avery@example.com',
    phone: '+351 912 345 678',
    headline: 'Senior backend engineer',
    summary: 'Backend engineer with 9 years building payment platforms.',
    city: 'Lisbon',
    countryCode: 'PT',
    links: [
      { label: 'LinkedIn', url: 'https://linkedin.com/in/jordanavery' },
      { label: 'GitHub', url: 'https://github.com/javery' }
    ],
    workPreferences: {
      remoteOnly: true,
      timezone: 'Europe/Lisbon',
      seniority: 'senior',
      mustHaveSkills: []
    },
    updatedAt: NOW
  }
}

function answer(question: string, value: string, tags: string[] = []): ApplicationAnswer {
  return {
    id: crypto.randomUUID(),
    question,
    answer: value,
    tags,
    createdAt: NOW,
    updatedAt: NOW
  }
}

function field(overrides: Partial<ApplicationFormField> = {}): ApplicationFormField {
  return {
    backendNodeId: 1,
    nodeId: '1',
    label: 'Email',
    groupLabel: null,
    fieldType: 'text',
    required: false,
    options: [],
    name: null,
    autocomplete: null,
    placeholder: null,
    helpText: null,
    maxLength: null,
    checked: null,
    ...overrides
  }
}

function option(label: string, value = label): ApplicationOption {
  return { label, value }
}

function posting(): JobPosting {
  return {
    id: crypto.randomUUID(),
    source: 'remoteok',
    sourceJobId: 'fixture-1',
    title: 'Senior DevOps Engineer',
    company: 'Lemon.io',
    companySlug: 'lemon-io',
    url: 'https://example.com/jobs/1',
    applyUrl: 'https://example.com/apply',
    descriptionText: 'Kubernetes and Terraform.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: null,
    fetchedAt: NOW,
    enrichedAt: null,
    locations: []
  }
}

describe('classifyField', () => {
  it('blocks consent checkboxes but leaves work-authorization questions alone', () => {
    expect(
      classifyField(
        field({ label: 'I agree to the terms and privacy policy', fieldType: 'checkbox' })
      ).disposition
    ).toBe('blocked')
    expect(
      classifyField(
        field({ label: 'I certify that the information is accurate', fieldType: 'checkbox' })
      ).disposition
    ).toBe('blocked')
    expect(
      classifyField(field({ label: 'Are you authorized to work in the EU?', fieldType: 'select' }))
        .disposition
    ).toBe('mappable')
  })

  it('blocks CAPTCHA and sensitive identifiers, and keeps files manual', () => {
    expect(classifyField(field({ label: 'reCAPTCHA verification' })).disposition).toBe('blocked')
    expect(classifyField(field({ label: 'Social Security Number' })).disposition).toBe('blocked')
    expect(classifyField(field({ label: 'Resume', fieldType: 'file' })).disposition).toBe('manual')
    expect(
      classifyField(field({ label: 'Custom widget', fieldType: 'unsupported' })).disposition
    ).toBe('manual')
  })

  it('blocks demographic options when the group names the question', () => {
    expect(
      classifyField(field({ label: 'Man', groupLabel: 'Gender', fieldType: 'radio' })).disposition
    ).toBe('blocked')
    expect(
      classifyField(
        field({ label: 'Asian or Asian American', groupLabel: 'Race', fieldType: 'checkbox' })
      ).disposition
    ).toBe('blocked')
    expect(
      classifyField(field({ label: 'Under 30', groupLabel: 'Age', fieldType: 'radio' })).disposition
    ).toBe('blocked')
    expect(
      classifyField(field({ label: 'He/him', groupLabel: 'Pronouns', fieldType: 'select' }))
        .disposition
    ).toBe('blocked')
    expect(
      classifyField(
        field({ label: 'Yes', groupLabel: 'Do you identify as transgender?', fieldType: 'radio' })
      ).disposition
    ).toBe('blocked')
    expect(
      classifyField(
        field({ label: 'No', groupLabel: 'Are you Hispanic/Latino?', fieldType: 'radio' })
      ).disposition
    ).toBe('blocked')
    expect(
      classifyField(
        field({
          label: 'Parent',
          groupLabel: 'Which of the following communities do you belong to?',
          fieldType: 'checkbox'
        })
      ).disposition
    ).toBe('blocked')
  })
})

describe('localProposal', () => {
  it('maps profile fields and select options', () => {
    const sources = buildMappingSources(profile(), [], new Date(NOW))
    const email = localProposal(field({ label: 'Email address', fieldType: 'email' }), sources)
    expect(email?.value).toBe('jordan.avery@example.com')
    expect(email?.provenance).toBe('profile')

    const country = localProposal(
      field({
        label: 'Country of residence',
        fieldType: 'select',
        options: [option('Portugal', 'PT'), option('Spain', 'ES')]
      }),
      sources
    )
    expect(country?.value).toBe('Portugal')
  })

  it('maps a bare Name label even when the input name pollutes the text', () => {
    const sources = buildMappingSources(profile(), [], new Date(NOW))
    const name = localProposal(
      field({ label: 'Name*', name: '_systemfield_name', fieldType: 'text' }),
      sources
    )
    expect(name?.value).toBe('Jordan Avery')
  })

  it('maps answer-bank questions and their tags', () => {
    const answers = [answer('What are your salary expectations?', '90000', ['salary'])]
    const sources = buildMappingSources(profile(), answers, new Date(NOW))
    const salary = localProposal(
      field({ label: 'Expected compensation', fieldType: 'number' }),
      sources
    )
    expect(salary?.value).toBe('90000')
  })

  it('selects a radio option only when the answer agrees with it', () => {
    const answers = [answer('Are you authorized to work in the EU?', 'Yes', ['authorization'])]
    const sources = buildMappingSources(profile(), answers, new Date(NOW))
    const yes = localProposal(
      field({
        label: 'Yes',
        groupLabel: 'Are you authorized to work in the EU?',
        fieldType: 'radio'
      }),
      sources
    )
    const no = localProposal(
      field({
        label: 'No',
        groupLabel: 'Are you authorized to work in the EU?',
        fieldType: 'radio'
      }),
      sources
    )
    expect(yes?.value).toBe('Yes')
    expect(no?.value).toBeNull()
  })

  it('respects maxlength without truncating silently', () => {
    const sources = buildMappingSources(profile(), [], new Date(NOW))
    const short = localProposal(
      field({ label: 'Summary', fieldType: 'textarea', maxLength: 10 }),
      sources
    )
    expect(short?.value).toBeNull()
    expect(short?.reason).toContain('allows 10')
  })
})

describe('runApplicationMapping', () => {
  function fakeCopilot(sourceKey: string): Copilot {
    return {
      label: 'test/copilot',
      async map() {
        return {
          mappings: [{ backendNodeId: 2, sourceKey, confidence: 0.88, reason: 'Semantic match.' }],
          notes: [],
          model: 'test/copilot',
          path: 'json_schema',
          usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
          latencyMs: 5
        }
      }
    }
  }

  it('uses only allowlisted sources and refuses invented ones', async () => {
    const ambiguous = field({
      backendNodeId: 2,
      label: 'Primary contact',
      fieldType: 'text'
    })
    const result = await runApplicationMapping({
      fields: [ambiguous],
      profile: profile(),
      answers: [],
      posting: posting(),
      copilot: fakeCopilot('profile.location'),
      now: new Date(NOW)
    })
    expect(result.fields[0]?.proposedValue).toBe('Lisbon, Portugal')
    expect(result.report.copilot).toBe(1)
    expect(result.report.promptTokens).toBe(12)

    const invented = await runApplicationMapping({
      fields: [ambiguous],
      profile: profile(),
      answers: [],
      posting: posting(),
      copilot: fakeCopilot('profile.secret'),
      now: new Date(NOW)
    })
    expect(invented.fields[0]?.state).toBe('manual')
    expect(invented.report.warnings[0]).toContain('unlisted source')
  })

  it('keeps consent blocked even when the model tries to map it', async () => {
    const consent = field({
      backendNodeId: 2,
      label: 'I agree to the terms',
      fieldType: 'checkbox'
    })
    const result = await runApplicationMapping({
      fields: [consent],
      profile: profile(),
      answers: [answer('I agree to the terms', 'Yes')],
      posting: posting(),
      copilot: fakeCopilot('answer.anything'),
      now: new Date(NOW)
    })
    expect(result.fields[0]?.state).toBe('blocked')
    expect(result.fields[0]?.proposedValue).toBeNull()
  })

  it('falls back to local rules when Copilot fails', async () => {
    const copilot: Copilot = {
      label: 'test/copilot',
      async map() {
        throw new Error('provider down')
      }
    }
    const result = await runApplicationMapping({
      fields: [field({ label: 'Email', fieldType: 'email' })],
      profile: profile(),
      answers: [],
      posting: posting(),
      copilot,
      now: new Date(NOW)
    })
    expect(result.fields[0]?.proposedValue).toBe('jordan.avery@example.com')
    expect(result.report.warnings[0]).toContain('provider down')
  })
})
