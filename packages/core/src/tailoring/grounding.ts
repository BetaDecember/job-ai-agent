import type { JobPosting } from '../domain/job'
import type { Profile, ResumeBlock } from '../domain/profile'
import type { GroundedSentence, TailorOutput, WriterOutput } from '../domain/tailoring'
import { evidenceIsGrounded, normalizeGroundingText, numbersInText } from '../screening/grounding'

export interface GroundingSources {
  candidate: string
  posting: string
}

export function candidateSourceText(
  profile: Profile,
  resumeBlocks: readonly ResumeBlock[]
): string {
  return [
    profile.fullName ?? '',
    profile.headline ?? '',
    profile.summary ?? '',
    profile.city ?? '',
    profile.countryCode ?? '',
    ...profile.links.flatMap((link) => [link.label, link.url]),
    ...profile.workPreferences.mustHaveSkills,
    ...resumeBlocks.map((block) => block.text)
  ].join('\n')
}

export function postingSourceText(posting: JobPosting): string {
  return [
    posting.title,
    posting.company,
    posting.descriptionText ?? '',
    ...posting.locations.map((location) => location.raw)
  ].join('\n')
}

/**
 * A proposed sentence is grounded when at least one quoted evidence span
 * exists in the source, and every number in the sentence also appears in the
 * evidence. That catches the common failure where a rewrite quietly invents a
 * metric or a year while quoting real material beside it.
 */
export function groundSentence(
  proposal: { text: string; evidence: readonly string[] },
  source: string
): GroundedSentence {
  const text = proposal.text.trim()
  const quotes = proposal.evidence.map((quote) => quote.trim()).filter((quote) => quote.length >= 2)
  const valid = quotes.filter((quote) => evidenceIsGrounded(quote, source))
  const dropped = quotes.length - valid.length

  if (normalizeGroundingText(text).length < 2) {
    return { text, evidence: [], grounded: false, reason: 'sentence is empty' }
  }

  if (valid.length === 0) {
    return {
      text,
      evidence: [],
      grounded: false,
      reason:
        quotes.length === 0
          ? 'no evidence was supplied'
          : 'none of the supplied evidence appears in the source material'
    }
  }

  const evidenceText = normalizeGroundingText(valid.join('\n'))
  const missingNumber = numbersInText(text).find((number) => !evidenceText.includes(number))
  if (missingNumber) {
    return {
      text,
      evidence: valid,
      grounded: false,
      reason: `the value "${missingNumber}" does not appear in the supplied evidence`
    }
  }

  return {
    text,
    evidence: valid,
    grounded: true,
    reason: dropped > 0 ? `${dropped} evidence span(s) were not found and were dropped` : null
  }
}

export interface GroundedTailorEditProposal {
  baseBlockId: string
  kind: ResumeBlock['kind']
  ordinal: number
  originalText: string
  proposedText: string
  rationale: string
  state: 'proposed' | 'ungrounded'
  groundingReport: {
    sentences: GroundedSentence[]
    droppedEvidence: number
  }
}

export interface TailorGroundingResult {
  edits: GroundedTailorEditProposal[]
  rejected: { blockId: string | null; reason: string }[]
  notes: string[]
}

export function groundTailorOutput(input: {
  output: TailorOutput
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
}): TailorGroundingResult {
  const source = candidateSourceText(input.profile, input.resumeBlocks)
  const byId = new Map(input.resumeBlocks.map((block) => [block.id, block] as const))
  const seen = new Set<string>()
  const edits: GroundedTailorEditProposal[] = []
  const rejected: { blockId: string | null; reason: string }[] = []

  for (const proposal of input.output.edits) {
    const block = byId.get(proposal.blockId)
    if (!block) {
      rejected.push({ blockId: proposal.blockId, reason: 'the block no longer exists' })
      continue
    }
    if (seen.has(block.id)) {
      rejected.push({ blockId: block.id, reason: 'a second edit targeted the same block' })
      continue
    }

    const sentences: GroundedSentence[] = []
    let droppedEvidence = 0
    for (const sentence of proposal.sentences) {
      const grounded = groundSentence(sentence, source)
      const supplied = sentence.evidence.filter((quote) => quote.trim().length >= 2).length
      droppedEvidence += Math.max(0, supplied - grounded.evidence.length)
      sentences.push(grounded)
    }
    const proposedText = sentences
      .map((sentence) => sentence.text)
      .join(' ')
      .trim()
    if (normalizeGroundingText(proposedText) === normalizeGroundingText(block.text)) {
      rejected.push({ blockId: block.id, reason: 'the proposal did not change the block' })
      continue
    }
    seen.add(block.id)

    const ungrounded = sentences.filter((sentence) => !sentence.grounded)

    edits.push({
      baseBlockId: block.id,
      kind: block.kind,
      ordinal: block.ordinal,
      originalText: block.text,
      proposedText,
      rationale: proposal.rationale,
      state: ungrounded.length === 0 ? 'proposed' : 'ungrounded',
      groundingReport: { sentences, droppedEvidence }
    })
  }

  return { edits, rejected, notes: input.output.notes }
}

export interface CoverLetterGroundingResult {
  ok: boolean
  sentences: GroundedSentence[]
  rejected: GroundedSentence[]
  droppedSentences: number
  reason: string | null
}

export function groundWriterOutput(input: {
  output: WriterOutput
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
  posting: JobPosting
}): CoverLetterGroundingResult {
  const source = [
    candidateSourceText(input.profile, input.resumeBlocks),
    postingSourceText(input.posting)
  ].join('\n')

  const sentences = input.output.sentences.map((sentence) => groundSentence(sentence, source))
  const grounded = sentences.filter((sentence) => sentence.grounded)
  const rejected = sentences.filter((sentence) => !sentence.grounded)

  return {
    ok: grounded.length > 0,
    sentences: grounded,
    rejected,
    droppedSentences: rejected.length,
    reason:
      grounded.length === 0
        ? 'none of the drafted sentences could be grounded in the profile, resume, or posting'
        : null
  }
}

/** Local, deterministic subject line. Never model-generated, so it cannot drift. */
export function coverLetterSubject(posting: JobPosting): string {
  return `Application for ${posting.title} at ${posting.company}`
}

export function coverLetterBody(input: {
  sentences: readonly GroundedSentence[]
  profile: Pick<Profile, 'fullName'>
}): string {
  const name = input.profile.fullName?.trim() ?? ''
  return [
    'Dear Hiring Team,',
    '',
    input.sentences.map((sentence) => sentence.text).join(' '),
    '',
    'Sincerely,',
    ...(name.length > 0 ? [name] : [])
  ].join('\n')
}
