import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting, Profile, ResumeBlock, TailorOutput, WriterOutput } from '@job-ai/core'
import {
  coverLetterBody,
  coverLetterSubject,
  groundSentence,
  groundTailorOutput,
  groundWriterOutput
} from './grounding'

const NOW = '2026-11-04T12:00:00.000Z'

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'me',
    fullName: 'Ana Silva',
    email: 'ana@example.com',
    phone: null,
    headline: 'Senior backend engineer',
    summary: 'Backend engineer with 8 years building payment systems.',
    city: 'Lisbon',
    countryCode: 'PT',
    links: [],
    workPreferences: {
      remoteOnly: true,
      timezone: 'Europe/Lisbon',
      seniority: 'senior',
      mustHaveSkills: ['TypeScript']
    },
    updatedAt: NOW,
    ...overrides
  }
}

function block(text: string, overrides: Partial<ResumeBlock> = {}): ResumeBlock {
  return {
    id: randomUUID(),
    variantId: randomUUID(),
    kind: 'bullet',
    ordinal: 1,
    text,
    meta: {},
    ...overrides
  }
}

function posting(overrides: Partial<JobPosting> = {}): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Staff Platform Engineer',
    company: 'GitLab',
    companySlug: 'gitlab',
    url: 'https://example.com/jobs/1',
    applyUrl: null,
    descriptionText: 'Build a global CI platform with TypeScript and PostgreSQL.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: null,
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [],
    ...overrides
  }
}

describe('groundSentence', () => {
  it('accepts a sentence whose evidence is present verbatim', () => {
    const result = groundSentence(
      {
        text: 'Backend engineer with 8 years building payment systems.',
        evidence: ['8 years building payment systems']
      },
      'Backend engineer with 8 years building payment systems.'
    )
    expect(result.grounded).toBe(true)
    expect(result.reason).toBeNull()
  })

  it('rejects a sentence with no evidence', () => {
    const result = groundSentence({ text: 'Led a team of 20.', evidence: [] }, 'Led a team.')
    expect(result.grounded).toBe(false)
    expect(result.reason).toMatch(/no evidence/i)
  })

  it('rejects invented numbers even when other evidence exists', () => {
    const result = groundSentence(
      {
        text: 'Grew revenue 40% while leading the platform team.',
        evidence: ['leading the platform team']
      },
      'Leading the platform team.'
    )
    expect(result.grounded).toBe(false)
    expect(result.reason).toContain('40%')
  })

  it('drops an evidence span that is not in the source but keeps the sentence grounded', () => {
    const result = groundSentence(
      {
        text: 'Built payment systems.',
        evidence: ['Built payment systems', 'Managed a team of 12']
      },
      'Built payment systems for European merchants.'
    )
    expect(result.grounded).toBe(true)
    expect(result.reason).toMatch(/1 evidence span/i)
    expect(result.evidence).toEqual(['Built payment systems'])
  })
})

describe('groundTailorOutput', () => {
  const summary = block('Backend engineer focused on payments.', {
    kind: 'summary',
    ordinal: 0
  })
  const bullet = block('Built payment systems for European merchants.')

  it('accepts edits grounded in the candidate material', () => {
    const output: TailorOutput = {
      edits: [
        {
          blockId: summary.id,
          sentences: [
            {
              text: 'Senior backend engineer focused on payment platforms.',
              evidence: ['Senior backend engineer', 'payment systems']
            }
          ],
          rationale: 'Mirrors the posting’s platform focus.'
        }
      ],
      notes: []
    }

    const result = groundTailorOutput({
      output,
      profile: profile(),
      resumeBlocks: [summary, bullet]
    })

    expect(result.rejected).toHaveLength(0)
    expect(result.edits).toHaveLength(1)
    expect(result.edits[0]?.state).toBe('proposed')
    expect(result.edits[0]?.proposedText).toBe(
      'Senior backend engineer focused on payment platforms.'
    )
  })

  it('will not ground a resume claim in the job posting', () => {
    const output: TailorOutput = {
      edits: [
        {
          blockId: bullet.id,
          sentences: [
            {
              text: 'Built a global CI platform with TypeScript.',
              evidence: ['global CI platform with TypeScript']
            }
          ],
          rationale: 'Matches the posting.'
        }
      ],
      notes: []
    }

    const result = groundTailorOutput({
      output,
      profile: profile(),
      resumeBlocks: [summary, bullet]
    })

    expect(result.edits[0]?.state).toBe('ungrounded')
    expect(result.edits[0]?.groundingReport.sentences[0]?.reason).toMatch(/appears in the source/i)
  })

  it('rejects unknown and duplicate blocks and no-op edits', () => {
    const output: TailorOutput = {
      edits: [
        {
          blockId: randomUUID(),
          sentences: [{ text: 'Anything.', evidence: ['anything'] }],
          rationale: 'Unknown.'
        },
        {
          blockId: bullet.id,
          sentences: [
            {
              text: 'Built payment systems for European merchants.',
              evidence: ['Built payment systems for European merchants.']
            }
          ],
          rationale: 'No-op.'
        },
        {
          blockId: bullet.id,
          sentences: [
            {
              text: 'Built payment rails for European merchants.',
              evidence: ['Built payment systems']
            }
          ],
          rationale: 'First real edit.'
        },
        {
          blockId: bullet.id,
          sentences: [
            {
              text: 'Built payment systems for European merchants.',
              evidence: ['Built payment systems']
            }
          ],
          rationale: 'Duplicate.'
        }
      ],
      notes: ['Tightened two bullets.']
    }

    const result = groundTailorOutput({
      output,
      profile: profile(),
      resumeBlocks: [summary, bullet]
    })

    expect(result.edits).toHaveLength(1)
    expect(result.rejected.map((item) => item.reason)).toEqual([
      'the block no longer exists',
      'the proposal did not change the block',
      'a second edit targeted the same block'
    ])
    expect(result.notes).toEqual(['Tightened two bullets.'])
  })
})

describe('groundWriterOutput', () => {
  const bullet = block('Built payment systems for European merchants.')

  it('allows evidence from the posting for company-facing sentences', () => {
    const output: WriterOutput = {
      sentences: [
        {
          text: 'I am applying for the Staff Platform Engineer role at GitLab.',
          evidence: ['Staff Platform Engineer', 'GitLab']
        },
        {
          text: 'I built payment systems for European merchants.',
          evidence: ['Built payment systems for European merchants.']
        },
        {
          text: 'I work with TypeScript.',
          evidence: ['TypeScript']
        }
      ]
    }

    const result = groundWriterOutput({
      output,
      profile: profile(),
      resumeBlocks: [bullet],
      posting: posting()
    })

    expect(result.ok).toBe(true)
    expect(result.sentences).toHaveLength(3)
    expect(result.droppedSentences).toBe(0)
  })

  it('surfaces sentences that cannot be grounded', () => {
    const output: WriterOutput = {
      sentences: [
        {
          text: 'I am applying for the Staff Platform Engineer role at GitLab.',
          evidence: ['Staff Platform Engineer', 'GitLab']
        },
        {
          text: 'I increased revenue by 40% in one quarter.',
          evidence: ['payment systems']
        },
        {
          text: 'I work with TypeScript.',
          evidence: ['TypeScript']
        }
      ]
    }

    const result = groundWriterOutput({
      output,
      profile: profile(),
      resumeBlocks: [bullet],
      posting: posting()
    })

    expect(result.ok).toBe(true)
    expect(result.sentences).toHaveLength(2)
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0]?.reason).toContain('40%')
  })

  it('fails when nothing is grounded', () => {
    const output: WriterOutput = {
      sentences: [
        { text: 'I led a team of 20.', evidence: ['not in the source'] },
        { text: 'I hold a PhD.', evidence: ['not in the source'] },
        { text: 'I speak Japanese.', evidence: ['not in the source'] }
      ]
    }

    const result = groundWriterOutput({
      output,
      profile: profile(),
      resumeBlocks: [bullet],
      posting: posting()
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/none of the drafted sentences/i)
  })
})

describe('cover letter framing', () => {
  it('builds a deterministic subject and body', () => {
    const value = posting()
    expect(coverLetterSubject(value)).toBe('Application for Staff Platform Engineer at GitLab')
    expect(
      coverLetterBody({
        profile: { fullName: 'Ana Silva' },
        sentences: [
          { text: 'I build payment systems.', evidence: [], grounded: true, reason: null }
        ]
      })
    ).toContain('Dear Hiring Team,')
  })
})
