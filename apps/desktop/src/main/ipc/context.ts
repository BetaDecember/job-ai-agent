import { createAnalyst, type Analyst } from '@job-ai/agents'
import {
  clampThreshold,
  CONNECTOR_BOARDS_SETTING,
  DEFAULT_SCREENING_THRESHOLD,
  parseBoards,
  SCREENING_THRESHOLD_SETTING,
  type BoardSlug,
  type ModelEntry,
  type ProviderRecord,
  type ResumeBlock
} from '@job-ai/core'
import {
  getProfile,
  getSetting,
  invalidateStaleMatches,
  listResumeBlocks,
  listResumeVariants,
  profileHashOf,
  readSecret,
  type ModelRow,
  type ProviderRow
} from '@job-ai/db'
import type { TokenUsage } from '@job-ai/llm'
import { requireDatabase } from '../db'
import { getVault } from '../keychain'
import { endpointFor } from '../provider-access'
import { resolveAgentModel, structuredOutputOf } from '../agent-resolution'

export function vaultMode(): 'keychain' | 'dev-fallback' {
  return getVault().mode === 'keychain' ? 'keychain' : 'dev-fallback'
}

export function toProviderRecord(row: ProviderRow): ProviderRecord {
  const stored = readSecret(requireDatabase(), row.id, 'api_key')
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    baseUrl: row.baseUrl,
    authStyle: row.authStyle,
    headerName: row.headerName,
    modelsPath: row.modelsPath,
    discovery: row.discovery,
    hasCredential: stored !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

export function toModelEntry(row: ModelRow): ModelEntry {
  return {
    providerId: row.providerId,
    modelId: row.modelId,
    label: row.label,
    available: row.available,
    source: row.source,
    capability: row.capability,
    fetchedAt: row.fetchedAt,
    expiresAt: row.expiresAt
  }
}

export function secretField(provider: string, label: string): string | null {
  const stored = readSecret(requireDatabase(), provider, label)
  if (!stored) return null

  return getVault().openField(provider, label, {
    ciphertext: stored.ciphertext,
    iv: stored.iv,
    authTag: stored.authTag,
    keyVersion: stored.keyVersion
  })
}

export function adzunaCredentials(): { appId: string; appKey: string } | undefined {
  const appId = secretField('adzuna', 'app_id')
  const appKey = secretField('adzuna', 'app_key')
  return appId && appKey ? { appId, appKey } : undefined
}

/** Stored boards are the fallback when a caller does not pass boards explicitly. */
export function configuredBoards(): BoardSlug[] {
  const stored = getSetting(requireDatabase(), CONNECTOR_BOARDS_SETTING)
  return stored.found ? parseBoards(stored.value) : []
}

export function storedScreeningThreshold(): number {
  const stored = getSetting(requireDatabase(), SCREENING_THRESHOLD_SETTING)
  return stored.found ? clampThreshold(stored.value) : DEFAULT_SCREENING_THRESHOLD
}

export interface ScreeningContext {
  profile: ReturnType<typeof getProfile>
  profileHash: string | null
  resumeBlocks: ResumeBlock[]
}

export function screeningContext(): ScreeningContext {
  const db = requireDatabase()
  const profile = getProfile(db)
  if (!profile) return { profile: null, profileHash: null, resumeBlocks: [] }

  const defaultResume = listResumeVariants(db).find((variant) => variant.isDefault) ?? null
  const resumeBlocks = defaultResume ? listResumeBlocks(db, defaultResume.id) : []
  return {
    profile,
    profileHash: profileHashOf(profile, resumeBlocks),
    resumeBlocks
  }
}

/** A profile or default-resume edit makes old matches invisible and stale. */
export function invalidateScreening(): void {
  const { profileHash } = screeningContext()
  if (profileHash) invalidateStaleMatches(requireDatabase(), profileHash)
}

export interface AnalystResolution {
  analyst: Analyst | null
  reason: string | null
  providerId: string | null
  modelId: string | null
  model: ModelRow | null
}

export function resolveAnalyst(): AnalystResolution {
  const resolution = resolveAgentModel('analyst')
  if (!resolution.ok) {
    return {
      analyst: null,
      reason: resolution.reason,
      providerId: null,
      modelId: null,
      model: null
    }
  }

  return {
    analyst: createAnalyst({
      endpoint: endpointFor(resolution.provider),
      credential: resolution.credential,
      modelId: resolution.modelId,
      structuredOutput: structuredOutputOf(resolution),
      label: `${resolution.providerId}/${resolution.modelId}`
    }),
    reason: null,
    providerId: resolution.providerId,
    modelId: resolution.modelId,
    model: resolution.model
  }
}

export function estimateCost(model: ModelRow | null, usage: TokenUsage): number {
  if (!model) return 0
  const promptPrice = model.capability.promptPricePerMillion
  const completionPrice = model.capability.completionPricePerMillion
  const promptCost = promptPrice === null ? 0 : (usage.promptTokens / 1_000_000) * promptPrice
  const completionCost =
    completionPrice === null ? 0 : (usage.completionTokens / 1_000_000) * completionPrice
  return promptCost + completionCost
}

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
