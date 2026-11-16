import type { ApplicationProvenance } from '@job-ai/core'

/** One value the mapper is allowed to choose. Field labels never supply values. */
export interface MappingSource {
  key: string
  kind: 'profile' | 'answer' | 'generated'
  label: string
  value: string
  /** Extra spellings that may match a select option (country code, city, …). */
  alternates: string[]
  tags: string[]
}

export interface LocalProposal {
  sourceKey: string
  provenance: ApplicationProvenance
  sourceLabel: string
  confidence: number
  reason: string
  /** Resolved value after select/radio/maxlength validation. Null means unsafe. */
  value: string | null
}

export type FieldDisposition = 'blocked' | 'manual' | 'mappable'

export interface FieldClassification {
  disposition: FieldDisposition
  reason: string | null
}

export interface CopilotMapping {
  backendNodeId: number
  sourceKey: string
  confidence: number
  reason: string
}

export interface MappingReportLike {
  model: string | null
  path: string | null
  local: number
  copilot: number
  blocked: number
  manual: number
  warnings: string[]
  promptTokens: number
  completionTokens: number
}
