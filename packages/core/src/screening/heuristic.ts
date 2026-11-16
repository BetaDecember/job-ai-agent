import type { JobMatch, JobPosting } from '../domain/job'
import type { Profile, ResumeBlock } from '../domain/profile'
import { inferSeniority } from './prefilter'
import { mentionsSkill } from './prefilter'

const SKILL_VOCABULARY = [
  'TypeScript',
  'JavaScript',
  'Python',
  'Go',
  'Rust',
  'Java',
  'Kotlin',
  'Swift',
  'C++',
  'C#',
  'Ruby',
  'PHP',
  'Scala',
  'Elixir',
  'SQL',
  'PostgreSQL',
  'MySQL',
  'MongoDB',
  'Redis',
  'Kafka',
  'RabbitMQ',
  'Kubernetes',
  'Docker',
  'Terraform',
  'AWS',
  'GCP',
  'Azure',
  'React',
  'Vue',
  'Angular',
  'Node.js',
  'GraphQL',
  'gRPC',
  'REST',
  'distributed systems',
  'microservices',
  'event-driven',
  'payments',
  'fintech',
  'data pipelines',
  'Spark',
  'Airflow',
  'Snowflake',
  'dbt'
] as const

const STOP_WORDS = new Set([
  'and',
  'or',
  'of',
  'the',
  'a',
  'an',
  'for',
  'to',
  'in',
  'at',
  'with',
  'role',
  'job',
  'remote'
])

const SENIORITY_ORDER = {
  intern: 0,
  junior: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  principal: 5,
  director: 6
} as const

function words(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
}

function splitSkillList(value: string): string[] {
  return value
    .split(/[,;|•\n]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 1)
}

function unique(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const key = value.toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

function profileSkills(profile: Profile, resumeBlocks: readonly ResumeBlock[]): string[] {
  const fromResume = resumeBlocks
    .filter((block) => block.kind === 'skill')
    .flatMap((block) => splitSkillList(block.text))
  return unique([...profile.workPreferences.mustHaveSkills, ...fromResume])
}

function locationSignal(posting: JobPosting): JobPosting['locations'][number] | null {
  return (
    posting.locations.find(
      (location) => location.workMode === 'remote' || location.scope === 'anywhere'
    ) ??
    posting.locations.find((location) => location.workMode === 'hybrid') ??
    null
  )
}

function recencyScore(posting: JobPosting): { score: number; days: number | null } {
  if (!posting.postedAt) return { score: 4, days: null }
  const posted = Date.parse(posting.postedAt)
  const fetched = Date.parse(posting.fetchedAt)
  if (Number.isNaN(posted) || Number.isNaN(fetched)) return { score: 4, days: null }

  const days = Math.max(0, (fetched - posted) / (24 * 60 * 60 * 1000))
  if (days <= 7) return { score: 10, days }
  if (days <= 30) return { score: 6, days }
  if (days <= 90) return { score: 2, days }
  return { score: 0, days }
}

function seniorityScore(profile: Profile, posting: JobPosting): number {
  const target = profile.workPreferences.seniority
  const job = inferSeniority(posting.title)
  if (target === 'any') return 10
  if (!job) return 8
  const distance = Math.abs(SENIORITY_ORDER[target] - SENIORITY_ORDER[job])
  if (distance === 0) return 15
  if (distance === 1) return 10
  return 0
}

export interface HeuristicInput {
  profile: Profile
  resumeBlocks: readonly ResumeBlock[]
  posting: JobPosting
  profileHash: string
  createdAt: string
}

/**
 * The deterministic fallback scorer. This is also the scorer used when no
 * analyst model is assigned. Every input that changes the result is persisted
 * in the posting, profile, resume or profile hash — never the wall clock.
 */
export function heuristicMatch(input: HeuristicInput): JobMatch {
  const { profile, resumeBlocks, posting } = input
  const skills = profileSkills(profile, resumeBlocks)
  const postingText = [
    posting.title,
    posting.company,
    posting.descriptionText ?? '',
    ...posting.locations.map((location) => location.raw)
  ].join('\n')

  const matchedSkills = skills.filter((skill) => mentionsSkill(postingText, skill))
  const missingSkills = SKILL_VOCABULARY.filter(
    (skill) =>
      !skills.some((owned) => owned.toLowerCase() === skill.toLowerCase()) &&
      mentionsSkill(postingText, skill)
  ).slice(0, 6)

  const profileWords = new Set(
    words(
      [
        profile.headline ?? '',
        profile.summary ?? '',
        ...resumeBlocks
          .filter((block) => block.kind === 'role' || block.kind === 'summary')
          .map((block) => block.text)
      ].join('\n')
    )
  )
  const titleWords = unique(words(posting.title))
  const titleHits = titleWords.filter((word) => profileWords.has(word))
  const titleRatio = titleWords.length === 0 ? 0 : titleHits.length / titleWords.length
  const titleScore = Math.round(20 * titleRatio)

  const skillDenominator = Math.min(Math.max(skills.length, 1), 8)
  const skillScore = Math.min(
    45,
    Math.round(45 * (Math.min(matchedSkills.length, skillDenominator) / skillDenominator))
  )

  const location = locationSignal(posting)
  const remote = location?.workMode === 'remote' || location?.scope === 'anywhere'
  const remoteScore = profile.workPreferences.remoteOnly ? (remote ? 10 : 0) : 10
  const seniority = seniorityScore(profile, posting)
  const recency = recencyScore(posting)

  const score = Math.max(
    0,
    Math.min(100, skillScore + titleScore + seniority + remoteScore + recency.score)
  )

  const matchedSignals: string[] = matchedSkills.map((skill) => `Skill: ${skill}`)
  if (titleHits.length > 0) matchedSignals.push(`Title: ${titleHits.slice(0, 4).join(', ')}`)

  const targetSeniority = profile.workPreferences.seniority
  const jobSeniority = inferSeniority(posting.title)
  if (targetSeniority !== 'any' && jobSeniority) {
    const distance = Math.abs(SENIORITY_ORDER[targetSeniority] - SENIORITY_ORDER[jobSeniority])
    if (distance <= 1) {
      matchedSignals.push(`Seniority: ${jobSeniority} role, target ${targetSeniority}`)
    }
  }

  if (remote && location) matchedSignals.push(`Remote: ${location.raw}`)
  if (recency.days !== null && recency.days <= 7) matchedSignals.push('Posted: within 7 days')

  // A score is never allowed to appear without at least one concrete signal.
  if (matchedSignals.length === 0) matchedSignals.push(`Role: ${posting.title}`)

  const missingSignals: string[] = missingSkills.map((skill) => `Skill: ${skill}`)
  if (profile.workPreferences.remoteOnly && !remote) {
    missingSignals.push('Remote: eligibility not stated')
  }
  if (!posting.descriptionText) missingSignals.push('Description: not available')

  const evidence: string[] = [
    `${matchedSkills.length} of ${skills.length} profile skills appear in the posting${
      matchedSkills.length > 0 ? ` (${matchedSkills.slice(0, 4).join(', ')})` : ''
    }`,
    titleHits.length > 0
      ? `${titleHits.length} of ${titleWords.length} title terms match`
      : 'no title terms overlap',
    remote
      ? 'the role is remote'
      : profile.workPreferences.remoteOnly
        ? 'remote eligibility is not stated'
        : 'remote work is not required',
    recency.days === null
      ? 'the posting date is unknown'
      : `posted ${Math.round(recency.days)} day${Math.round(recency.days) === 1 ? '' : 's'} before it was fetched`
  ]

  return {
    jobId: posting.id,
    profileHash: input.profileHash,
    score,
    verdict: score >= 80 ? 'strong' : score >= 60 ? 'possible' : 'weak',
    rationale: `Heuristic score ${score}/100 — ${evidence.join('; ')}.`,
    matchedSignals: matchedSignals.slice(0, 12),
    missingSignals: unique(missingSignals).slice(0, 8),
    model: 'heuristic',
    scorer: 'heuristic',
    createdAt: input.createdAt
  }
}
