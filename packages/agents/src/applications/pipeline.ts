import type {
  ApplicationAnswer,
  ApplicationFieldProposal,
  ApplicationFieldState,
  ApplicationFormField,
  ApplicationMapReport,
  ApplicationProvenance,
  JobPosting,
  Profile
} from '@job-ai/core'
import type { Copilot } from './copilot'
import { classifyField } from './classify'
import { localProposal } from './local'
import { resolveSourceValue } from './resolve'
import { buildMappingSources } from './sources'
import type { CopilotMapping, LocalProposal, MappingSource } from './types'

export interface ApplicationMappingInput {
  fields: readonly ApplicationFormField[]
  profile: Profile
  answers: readonly ApplicationAnswer[]
  posting: JobPosting
  copilot?: Copilot | null
  now?: Date
}

export interface ApplicationMappingResult {
  fields: ApplicationFieldProposal[]
  report: ApplicationMapReport
  model: string | null
  path: string | null
  usage: { promptTokens: number; completionTokens: number } | null
}

interface Chosen {
  source: MappingSource
  confidence: number
  reason: string
  origin: 'local' | 'copilot'
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function proposalOf(
  field: ApplicationFormField,
  state: ApplicationFieldState,
  reason: string | null
): ApplicationFieldProposal {
  return {
    backendNodeId: field.backendNodeId,
    nodeId: field.nodeId,
    label: field.label,
    groupLabel: field.groupLabel,
    fieldType: field.fieldType,
    required: field.required,
    options: field.options,
    proposedValue: null,
    provenance: 'none',
    sourceLabel: null,
    confidence: 0,
    state,
    reason
  }
}

function sourceProvenance(source: MappingSource): ApplicationProvenance {
  return source.kind === 'answer' ? 'answer_bank' : source.kind
}

function validateCopilot(
  fields: readonly ApplicationFormField[],
  sources: readonly MappingSource[],
  mappings: readonly CopilotMapping[],
  warnings: string[]
): Map<number, Chosen> {
  const allowed = new Map(fields.map((field) => [field.backendNodeId, field] as const))
  const sourceByKey = new Map(sources.map((source) => [source.key, source] as const))
  const chosen = new Map<number, Chosen>()
  const seen = new Set<number>()

  for (const mapping of mappings) {
    if (mapping.sourceKey === 'none') continue
    if (seen.has(mapping.backendNodeId)) {
      warnings.push(`Copilot returned more than one mapping for node ${mapping.backendNodeId}`)
      continue
    }
    seen.add(mapping.backendNodeId)

    const field = allowed.get(mapping.backendNodeId)
    if (!field) {
      warnings.push(`Copilot mapped an unknown control (${mapping.backendNodeId})`)
      continue
    }
    const source = sourceByKey.get(mapping.sourceKey)
    if (!source) {
      warnings.push(`Copilot chose an unlisted source “${mapping.sourceKey}”`)
      continue
    }
    if (resolveSourceValue(field, source).value === null) {
      warnings.push(`Copilot mapping for “${field.label}” did not fit the control`)
      continue
    }

    chosen.set(mapping.backendNodeId, {
      source,
      confidence: mapping.confidence,
      reason: mapping.reason,
      origin: 'copilot'
    })
  }

  return chosen
}

function chooseForField(
  local: LocalProposal | null,
  copilot: Chosen | undefined,
  sourceByKey: ReadonlyMap<string, MappingSource>
): Chosen | null {
  if (!local) return copilot ?? null
  const localSource = sourceByKey.get(local.sourceKey)
  if (!localSource) return copilot ?? null
  if (!copilot) {
    return {
      source: localSource,
      confidence: local.confidence,
      reason: local.reason,
      origin: 'local'
    }
  }
  // A deterministic exact match is more trustworthy than a model's self-report.
  if (local.confidence >= 0.9 || local.confidence + 0.05 >= copilot.confidence) {
    return {
      source: localSource,
      confidence: local.confidence,
      reason: local.reason,
      origin: 'local'
    }
  }
  return copilot
}

export async function runApplicationMapping(
  input: ApplicationMappingInput
): Promise<ApplicationMappingResult> {
  const now = input.now ?? new Date()
  const sources = buildMappingSources(input.profile, input.answers, now)
  const sourceByKey = new Map(sources.map((source) => [source.key, source] as const))
  const classifications = new Map(
    input.fields.map((field) => [field.backendNodeId, classifyField(field)] as const)
  )
  const local = new Map<number, LocalProposal>()
  for (const field of input.fields) {
    if (classifications.get(field.backendNodeId)?.disposition !== 'mappable') continue
    const proposal = localProposal(field, sources)
    if (proposal) local.set(field.backendNodeId, proposal)
  }

  const warnings: string[] = []
  const mappable = input.fields.filter(
    (field) => classifications.get(field.backendNodeId)?.disposition === 'mappable'
  )
  const copilot = new Map<number, Chosen>()
  let model: string | null = null
  let path: string | null = null
  let usage: { promptTokens: number; completionTokens: number } | null = null

  if (input.copilot && mappable.length > 0) {
    try {
      const result = await input.copilot.map({
        fields: mappable,
        sources,
        posting: input.posting
      })
      model = result.model
      path = result.path
      usage = {
        promptTokens: result.usage.promptTokens,
        completionTokens: result.usage.completionTokens
      }
      warnings.push(...result.notes)
      for (const [nodeId, choice] of validateCopilot(
        mappable,
        sources,
        result.mappings,
        warnings
      )) {
        copilot.set(nodeId, choice)
      }
    } catch (cause) {
      warnings.push(`Copilot mapping failed; local rules were used: ${messageOf(cause)}`)
    }
  }

  const proposals: ApplicationFieldProposal[] = []
  let localCount = 0
  let copilotCount = 0

  for (const field of input.fields) {
    const classification = classifications.get(field.backendNodeId)
    if (!classification) continue
    if (classification.disposition !== 'mappable') {
      proposals.push(proposalOf(field, classification.disposition, classification.reason))
      continue
    }

    const chosen = chooseForField(
      local.get(field.backendNodeId) ?? null,
      copilot.get(field.backendNodeId),
      sourceByKey
    )
    if (!chosen) {
      proposals.push(
        proposalOf(
          field,
          'manual',
          'No profile value or answer-bank entry matches this field. Complete it yourself.'
        )
      )
      continue
    }

    const resolved = resolveSourceValue(field, chosen.source)
    if (resolved.value === null) {
      proposals.push(proposalOf(field, 'manual', resolved.reason))
      continue
    }

    if (chosen.origin === 'copilot') copilotCount += 1
    else localCount += 1

    proposals.push({
      ...proposalOf(field, 'proposed', chosen.reason),
      proposedValue: resolved.value,
      provenance: sourceProvenance(chosen.source),
      sourceLabel: chosen.source.label,
      confidence: chosen.confidence
    })
  }

  const report: ApplicationMapReport = {
    model,
    path,
    local: localCount,
    copilot: copilotCount,
    blocked: proposals.filter((field) => field.state === 'blocked').length,
    manual: proposals.filter((field) => field.state === 'manual').length,
    warnings,
    promptTokens: usage?.promptTokens ?? 0,
    completionTokens: usage?.completionTokens ?? 0
  }

  return { fields: proposals, report, model, path, usage }
}
