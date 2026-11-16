import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { JobPosting, Profile, ResumeBlock, TailorOutput, WriterOutput } from '@job-ai/core'
import { runCoverLetter, runTailoring } from './pipeline'
import type { Tailor } from './tailor'
import type { Writer } from './writer'

const NOW = '2026-11-04T12:00:00.000Z'
const USAGE = { promptTokens: 10, completionTokens: 20, totalTokens: 30 }

function profile(): Profile {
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
      mustHaveSkills: []
    },
    updatedAt: NOW
  }
}

function block(text: string): ResumeBlock {
  return {
    id: randomUUID(),
    variantId: randomUUID(),
    kind: 'bullet',
    ordinal: 1,
    text,
    meta: {}
  }
}

function posting(): JobPosting {
  return {
    id: randomUUID(),
    source: 'remoteok',
    sourceJobId: randomUUID(),
    title: 'Staff Platform Engineer',
    company: 'GitLab',
    url: 'https://example.com/jobs/1',
    applyUrl: null,
    descriptionText: 'Build a global CI platform with TypeScript.',
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: null,
    fetchedAt: NOW,
    enrichedAt: null,
    locations: [],
    companySlug: null
  }
}

function fakeTailor(output: TailorOutput): Tailor {
  return {
    label: 'test/tailor',
    async propose() {
      return { output, model: 'test/tailor', path: 'json_schema', usage: USAGE, latencyMs: 12 }
    }
  }
}

describe('runTailoring', () => {
  it('returns grounded edits and surfaces rejected blocks', async () => {
    const bullet = block('Built payment systems for European merchants.')
    const output: TailorOutput = {
      edits: [
        {
          blockId: bullet.id,
          sentences: [
            {
              text: 'Built payment platforms for European merchants.',
              evidence: ['Built payment systems for European merchants.']
            }
          ],
          rationale: 'Emphasises platform work.'
        },
        {
          blockId: randomUUID(),
          sentences: [{ text: 'Anything.', evidence: ['anything'] }],
          rationale: 'Unknown block.'
        }
      ],
      notes: ['Skipped education.']
    }

    const result = await runTailoring({
      profile: profile(),
      resumeBlocks: [bullet],
      posting: posting(),
      tailor: fakeTailor(output)
    })

    expect(result.edits).toHaveLength(1)
    expect(result.edits[0]?.state).toBe('proposed')
    expect(result.rejected).toEqual([
      { blockId: expect.any(String), reason: 'the block no longer exists' }
    ])
    expect(result.notes).toEqual(['Skipped education.'])
    expect(result.usage.totalTokens).toBe(30)
  })
})

describe('runCoverLetter', () => {
  it('builds a grounded letter and reports dropped sentences', async () => {
    const bullet = block('Built payment systems for European merchants.')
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
          text: 'I led a team of 20 engineers.',
          evidence: ['Built payment systems for European merchants.']
        }
      ]
    }

    const writer: Writer = {
      label: 'test/writer',
      async draft() {
        return {
          output,
          model: 'test/writer',
          path: 'json_schema',
          usage: USAGE,
          latencyMs: 9
        }
      }
    }

    const result = await runCoverLetter({
      profile: profile(),
      resumeBlocks: [bullet],
      posting: posting(),
      writer
    })

    expect(result.ok).toBe(true)
    expect(result.subject).toContain('GitLab')
    expect(result.body).toContain('Dear Hiring Team,')
    expect(result.body).toContain('Ana Silva')
    expect(result.sentences).toHaveLength(2)
    expect(result.droppedSentences).toBe(1)
    expect(result.rejected[0]?.reason).toContain('20')
  })

  it('fails cleanly when no sentence is grounded', async () => {
    const bullet = block('Built payment systems for European merchants.')
    const writer: Writer = {
      label: 'test/writer',
      async draft() {
        return {
          output: {
            sentences: [
              { text: 'I led a team of 20.', evidence: ['not present'] },
              { text: 'I hold a PhD.', evidence: ['not present'] },
              { text: 'I speak Japanese.', evidence: ['not present'] }
            ]
          },
          model: 'test/writer',
          path: 'json_schema',
          usage: USAGE,
          latencyMs: 9
        }
      }
    }

    const result = await runCoverLetter({
      profile: profile(),
      resumeBlocks: [bullet],
      posting: posting(),
      writer
    })

    expect(result.ok).toBe(false)
    expect(result.sentences).toHaveLength(0)
    expect(result.reason).toMatch(/none of the drafted sentences/i)
  })
})
