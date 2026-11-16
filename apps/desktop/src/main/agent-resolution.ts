import {
  getAssignment,
  getModelRow,
  getProvider,
  type ModelRow,
  type ProviderRow
} from '@job-ai/db'
import type { ProviderCredential } from '@job-ai/llm'
import { requireDatabase } from './db'
import { credentialFor, endpointFor } from './provider-access'

export type ResolvableAgent = 'analyst' | 'tailor' | 'writer' | 'copilot'

export interface AgentModelResolution {
  ok: true
  provider: ProviderRow
  model: ModelRow
  credential: ProviderCredential
  providerId: string
  modelId: string
}

export interface AgentModelFailure {
  ok: false
  reason: string
}

/**
 * One resolution path for every agent. All failures return a human-readable
 * reason so the UI can say why a model-backed action is unavailable rather
 * than silently degrading.
 */
export function resolveAgentModel(role: ResolvableAgent): AgentModelResolution | AgentModelFailure {
  const db = requireDatabase()
  const assignment = getAssignment(db, role)
  if (!assignment) {
    return { ok: false, reason: `No ${role} model is assigned in Providers` }
  }

  const provider = getProvider(db, assignment.providerId)
  if (!provider) {
    return {
      ok: false,
      reason: `The ${role} provider "${assignment.providerId}" no longer exists`
    }
  }

  const model = getModelRow(db, assignment.providerId, assignment.modelId)
  if (!model || !model.available) {
    return {
      ok: false,
      reason: `${assignment.modelId} is not available from ${provider.label}`
    }
  }

  if (model.capability.structuredOutput === 'none') {
    return {
      ok: false,
      reason: `${assignment.modelId} has no structured-output path; probe another model`
    }
  }

  const credential = credentialFor(provider)
  if (provider.authStyle !== 'none' && !credential.apiKey) {
    return { ok: false, reason: `No API key is stored for ${provider.label}` }
  }

  return {
    ok: true,
    provider,
    model,
    credential,
    providerId: provider.id,
    modelId: assignment.modelId
  }
}

export { endpointFor }

/** Narrow the stored capability once, because "none" is never valid for an agent. */
export function structuredOutputOf(
  resolution: AgentModelResolution
): 'json_schema' | 'tool_call' | 'repair' | null {
  const path = resolution.model.capability.structuredOutput
  return path === 'none' ? null : path
}
