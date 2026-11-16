import { normalizeModelIds } from '@job-ai/core'
import {
  applyDiscovery,
  clearAssignment,
  declareModels,
  deleteCustomProvider,
  deleteDeclaredModel,
  deleteSecretsForProvider,
  getModelRow,
  getProvider,
  listAssignments,
  listModels as listModelRows,
  listProviders,
  setAssignment,
  upsertCustomProvider,
  upsertProbedModel
} from '@job-ai/db'
import { listModels, MODELS_TTL_MS, probeModel } from '@job-ai/llm'
import { requireDatabase } from '../db'
import { credentialFor, endpointFor, requireProvider } from '../provider-access'
import { toModelEntry, toProviderRecord } from './context'
import type { Handle } from './handle'

/** Providers, their discovered or declared models, and role assignments. */
export function registerProviderHandlers(handle: Handle): void {
  handle('providers:list', () => ({
    providers: listProviders(requireDatabase()).map(toProviderRecord)
  }))

  handle('providers:save', (input) => {
    const existing = getProvider(requireDatabase(), input.id)
    if (existing?.kind === 'builtin') {
      throw new Error('Built-in providers cannot be edited')
    }

    const saved = upsertCustomProvider(requireDatabase(), input, new Date().toISOString())
    return toProviderRecord(saved)
  })

  handle('providers:delete', (input) => {
    const existing = getProvider(requireDatabase(), input.id)
    if (!existing) return { deleted: false }
    if (existing.kind === 'builtin') {
      throw new Error('Built-in providers cannot be deleted')
    }

    deleteSecretsForProvider(requireDatabase(), input.id)
    return { deleted: deleteCustomProvider(requireDatabase(), input.id) }
  })

  handle('models:list', (input) => ({
    models: listModelRows(requireDatabase(), input.providerId).map(toModelEntry)
  }))

  handle('models:refresh', async (input) => {
    const provider = requireProvider(input.providerId)
    const now = new Date().toISOString()

    if (provider.discovery === 'static') {
      return {
        providerId: provider.id,
        fetchedAt: now,
        discovered: 0,
        unavailable: 0,
        skipped: true
      }
    }

    const discovered = await listModels(endpointFor(provider), credentialFor(provider))
    if (discovered.length === 0) {
      throw new Error(`${provider.label} returned an empty model list`)
    }

    const stats = applyDiscovery(requireDatabase(), provider.id, discovered, now, MODELS_TTL_MS)

    return {
      providerId: provider.id,
      fetchedAt: now,
      discovered: stats.discovered,
      unavailable: stats.unavailable,
      skipped: false
    }
  })

  handle('models:probe', async (input) => {
    const provider = requireProvider(input.providerId)
    const credential = credentialFor(provider)
    if (provider.authStyle !== 'none' && !credential.apiKey) {
      throw new Error(`Add an API key for ${provider.label} before probing a model`)
    }

    const result = await probeModel(endpointFor(provider), credential, input.modelId)

    const existing = getModelRow(requireDatabase(), provider.id, input.modelId)
    const row = upsertProbedModel(
      requireDatabase(),
      provider.id,
      input.modelId,
      {
        contextLength: existing?.capability.contextLength ?? null,
        supportsTools: result.supportsTools,
        structuredOutput: result.structuredOutput,
        promptPricePerMillion: existing?.capability.promptPricePerMillion ?? null,
        completionPricePerMillion: existing?.capability.completionPricePerMillion ?? null,
        modality: existing?.capability.modality ?? null,
        probeVersion: result.probeVersion
      },
      new Date().toISOString()
    )

    return toModelEntry(row)
  })

  handle('models:declare', (input) => {
    const provider = requireProvider(input.providerId)
    const modelIds = normalizeModelIds(input.modelIds)
    if (modelIds.length === 0) {
      throw new Error('Enter at least one model id')
    }

    const rows = declareModels(requireDatabase(), provider.id, modelIds, new Date().toISOString())
    return {
      providerId: provider.id,
      declared: rows.length,
      models: rows.map(toModelEntry)
    }
  })

  handle('models:remove', (input) => {
    const provider = requireProvider(input.providerId)
    const existing = getModelRow(requireDatabase(), provider.id, input.modelId)
    if (!existing) return { removed: false }
    if (existing.source !== 'declared') {
      throw new Error('Only manually declared models can be removed')
    }

    return { removed: deleteDeclaredModel(requireDatabase(), provider.id, input.modelId) }
  })

  handle('assignments:list', () => ({
    assignments: listAssignments(requireDatabase())
  }))

  handle('assignments:set', (input) => {
    const model = getModelRow(requireDatabase(), input.providerId, input.modelId)
    if (!model) throw new Error('Refresh that provider\u2019s models first')
    if (!model.available) {
      throw new Error(`${input.modelId} is no longer offered by its provider`)
    }

    return setAssignment(
      requireDatabase(),
      input.role,
      input.providerId,
      input.modelId,
      new Date().toISOString()
    )
  })

  handle('assignments:clear', (input) => ({
    cleared: clearAssignment(requireDatabase(), input.role)
  }))
}
