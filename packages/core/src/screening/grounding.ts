import type { JobPosting } from '../domain/job'
import type { Profile, ResumeBlock } from '../domain/profile'
import type { AnalystOutput } from '../domain/screening'

export function normalizeGroundingText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const NUMBER_PATTERN = /\b\d[\d,.]*\s*(?:%|percent|years?|yrs?)?/gi

/** Numbers and durations are the most common way a rewrite invents a fact. */
export function numbersInText(value: string): string[] {
  return (value.match(NUMBER_PATTERN) ?? [])
    .map((token) => normalizeGroundingText(token).replace(/\s+/g, ' '))
    .filter((token) => token.length > 0)
}

/**
 * Evidence may quote a long passage, but the model is told to copy it exactly.
 * Ellipses are accepted as an explicit elision as long as every fragment is
 * present in the source.
 */
export function evidenceIsGrounded(evidence: string, source: string): boolean {
  const haystack = normalizeGroundingText(source)
  const fragments = evidence
    .split(/\s*(?:\.{3,}|…)\s*/)
    .map((fragment) => normalizeGroundingText(fragment).replace(/^["']|["']$/g, ''))
    .filter((fragment) => fragment.length >= 2)

  if (fragments.length === 0) return false
  return fragments.every((fragment) => haystack.includes(fragment))
}

export interface GroundingInput {
  output: AnalystOutput
  posting: JobPosting
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
}

export interface GroundingResult {
  ok: boolean
  output: AnalystOutput | null
  droppedMatched: number
  droppedMissing: number
  reason: string | null
}

/**
 * Drops any matched signal whose evidence cannot be found in the posting or
 * the candidate's own material. A response with nothing left is rejected so the
 * caller can fall back rather than display an invented match.
 */
export function groundAnalystOutput(input: GroundingInput): GroundingResult {
  const postingText = [
    input.posting.title,
    input.posting.company,
    input.posting.descriptionText ?? '',
    ...input.posting.locations.map((location) => location.raw)
  ].join('\n')

  const profileText = [
    input.profile.headline ?? '',
    input.profile.summary ?? '',
    input.profile.city ?? '',
    input.profile.countryCode ?? '',
    ...input.profile.links.flatMap((link) => [link.label, link.url]),
    ...input.resumeBlocks.map((block) => block.text)
  ].join('\n')

  const source = `${postingText}\n${profileText}`
  const seenMatched = new Set<string>()
  const matchedSignals = input.output.matchedSignals.filter((signal) => {
    const key = normalizeGroundingText(signal.label)
    if (seenMatched.has(key)) return false
    if (!evidenceIsGrounded(signal.evidence, source)) return false
    seenMatched.add(key)
    return true
  })

  const profileHaystack = normalizeGroundingText(profileText)
  const seenMissing = new Set<string>()
  const missingSignals = input.output.missingSignals.filter((signal) => {
    const key = normalizeGroundingText(signal)
    if (seenMissing.has(key)) return false
    const bare = normalizeGroundingText(signal.replace(/^[A-Za-z ]+:\s*/, ''))
    if (bare.length >= 2 && profileHaystack.includes(bare)) return false
    seenMissing.add(key)
    return true
  })

  const droppedMatched = input.output.matchedSignals.length - matchedSignals.length
  const droppedMissing = input.output.missingSignals.length - missingSignals.length

  if (matchedSignals.length === 0) {
    return {
      ok: false,
      output: null,
      droppedMatched,
      droppedMissing,
      reason: 'the analyst returned no signals grounded in the posting or profile'
    }
  }

  return {
    ok: true,
    output: {
      score: input.output.score,
      rationale: input.output.rationale,
      matchedSignals,
      missingSignals
    },
    droppedMatched,
    droppedMissing,
    reason: null
  }
}
