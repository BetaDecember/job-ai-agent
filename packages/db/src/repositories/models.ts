import type Database from 'better-sqlite3'
import type { ModelSource, StructuredOutputPath } from '@job-ai/core'

export interface DiscoveredModel {
  modelId: string
  label: string | null
  contextLength: number | null
  promptPricePerMillion: number | null
  completionPricePerMillion: number | null
  modality: string | null
  raw: unknown
}

export interface ProbedCapability {
  contextLength: number | null
  supportsTools: boolean | null
  structuredOutput: StructuredOutputPath | null
  promptPricePerMillion: number | null
  completionPricePerMillion: number | null
  modality: string | null
  probeVersion: number
}

export interface ModelRow {
  providerId: string
  modelId: string
  label: string | null
  available: boolean
  source: ModelSource
  capability: {
    contextLength: number | null
    supportsTools: boolean | null
    structuredOutput: StructuredOutputPath | null
    promptPricePerMillion: number | null
    completionPricePerMillion: number | null
    modality: string | null
    probedAt: string | null
    probeVersion: number | null
  }
  fetchedAt: string
  expiresAt: string
}

interface RawModelRow {
  provider_id: string
  model_id: string
  label: string | null
  available: number
  source: ModelSource
  context_length: number | null
  supports_tools: number | null
  structured_output: StructuredOutputPath | null
  prompt_price_per_million: number | null
  completion_price_per_million: number | null
  modality: string | null
  probe_version: number | null
  probed_at: string | null
  fetched_at: string
  expires_at: string
}

const SELECT = `
  SELECT provider_id, model_id, label, available, source, context_length, supports_tools,
         structured_output, prompt_price_per_million, completion_price_per_million, modality,
         probe_version, probed_at, fetched_at, expires_at
  FROM models`

function map(row: RawModelRow): ModelRow {
  return {
    providerId: row.provider_id,
    modelId: row.model_id,
    label: row.label,
    available: row.available === 1,
    source: row.source,
    capability: {
      contextLength: row.context_length,
      supportsTools: row.supports_tools === null ? null : row.supports_tools === 1,
      structuredOutput: row.structured_output,
      promptPricePerMillion: row.prompt_price_per_million,
      completionPricePerMillion: row.completion_price_per_million,
      modality: row.modality,
      probedAt: row.probed_at,
      probeVersion: row.probe_version
    },
    fetchedAt: row.fetched_at,
    expiresAt: row.expires_at
  }
}

export function listModels(db: Database.Database, providerId?: string): ModelRow[] {
  const rows = providerId
    ? (db
        .prepare(`${SELECT} WHERE provider_id = ? ORDER BY available DESC, model_id`)
        .all(providerId) as RawModelRow[])
    : (db
        .prepare(`${SELECT} ORDER BY provider_id, available DESC, model_id`)
        .all() as RawModelRow[])
  return rows.map(map)
}

export function getModelRow(
  db: Database.Database,
  providerId: string,
  modelId: string
): ModelRow | null {
  const row = db
    .prepare(`${SELECT} WHERE provider_id = ? AND model_id = ?`)
    .get(providerId, modelId) as RawModelRow | undefined
  return row ? map(row) : null
}

/**
 * Replaces the discovered view of one provider. Returning rows keep whatever
 * capability data was already known when the new payload omits a field, and
 * anything missing from the payload is marked unavailable rather than deleted.
 * Manually declared rows are left untouched: they never came from discovery.
 */
export function applyDiscovery(
  db: Database.Database,
  providerId: string,
  models: readonly DiscoveredModel[],
  now: string,
  ttlMs: number
): { discovered: number; unavailable: number } {
  if (models.length === 0) {
    return { discovered: 0, unavailable: countUnavailable(db, providerId) }
  }

  const expiresAt = new Date(Date.parse(now) + ttlMs).toISOString()

  const upsert = db.prepare(
    `INSERT INTO models
       (provider_id, model_id, label, available, source, context_length, prompt_price_per_million,
        completion_price_per_million, modality, raw_json, fetched_at, expires_at)
     VALUES (?, ?, ?, 1, 'discovered', ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (provider_id, model_id) DO UPDATE SET
       label = COALESCE(excluded.label, models.label),
       available = 1,
       source = 'discovered',
       context_length = COALESCE(excluded.context_length, models.context_length),
       prompt_price_per_million = COALESCE(excluded.prompt_price_per_million, models.prompt_price_per_million),
       completion_price_per_million = COALESCE(excluded.completion_price_per_million, models.completion_price_per_million),
       modality = COALESCE(excluded.modality, models.modality),
       raw_json = excluded.raw_json,
       fetched_at = excluded.fetched_at,
       expires_at = excluded.expires_at`
  )

  const transaction = db.transaction(() => {
    db.prepare(
      "UPDATE models SET available = 0 WHERE provider_id = ? AND source = 'discovered'"
    ).run(providerId)
    for (const model of models) {
      upsert.run(
        providerId,
        model.modelId,
        model.label,
        model.contextLength,
        model.promptPricePerMillion,
        model.completionPricePerMillion,
        model.modality,
        JSON.stringify(model.raw ?? {}),
        now,
        expiresAt
      )
    }
  })

  transaction()

  return { discovered: models.length, unavailable: countUnavailable(db, providerId) }
}

export function upsertProbedModel(
  db: Database.Database,
  providerId: string,
  modelId: string,
  capability: ProbedCapability,
  now: string
): ModelRow {
  const expiresAt = new Date(Date.parse(now) + 365 * 24 * 60 * 60 * 1000).toISOString()

  db.prepare(
    `INSERT INTO models
       (provider_id, model_id, available, source, context_length, supports_tools, structured_output,
        prompt_price_per_million, completion_price_per_million, modality, raw_json, probe_version,
        probed_at, fetched_at, expires_at)
     VALUES (?, ?, 1, 'declared', ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)
     ON CONFLICT (provider_id, model_id) DO UPDATE SET
       available = 1,
       context_length = COALESCE(excluded.context_length, models.context_length),
       supports_tools = COALESCE(excluded.supports_tools, models.supports_tools),
       structured_output = COALESCE(excluded.structured_output, models.structured_output),
       prompt_price_per_million = COALESCE(excluded.prompt_price_per_million, models.prompt_price_per_million),
       completion_price_per_million = COALESCE(excluded.completion_price_per_million, models.completion_price_per_million),
       modality = COALESCE(excluded.modality, models.modality),
       probe_version = excluded.probe_version,
       probed_at = excluded.probed_at,
       expires_at = excluded.expires_at`
  ).run(
    providerId,
    modelId,
    capability.contextLength,
    capability.supportsTools === null ? null : capability.supportsTools ? 1 : 0,
    capability.structuredOutput,
    capability.promptPricePerMillion,
    capability.completionPricePerMillion,
    capability.modality,
    capability.probeVersion,
    now,
    now,
    expiresAt
  )

  const row = getModelRow(db, providerId, modelId)
  if (!row) throw new Error('Model could not be cached')
  return row
}

export function declareModels(
  db: Database.Database,
  providerId: string,
  modelIds: readonly string[],
  now: string
): ModelRow[] {
  const expiresAt = new Date(Date.parse(now) + 365 * 24 * 60 * 60 * 1000).toISOString()

  const upsert = db.prepare(
    `INSERT INTO models
       (provider_id, model_id, available, source, raw_json, fetched_at, expires_at)
     VALUES (?, ?, 1, 'declared', '{}', ?, ?)
     ON CONFLICT (provider_id, model_id) DO UPDATE SET available = 1`
  )

  const transaction = db.transaction(() => {
    for (const modelId of modelIds) {
      upsert.run(providerId, modelId, now, expiresAt)
    }
  })
  transaction()

  return modelIds.map((modelId) => {
    const row = getModelRow(db, providerId, modelId)
    if (!row) throw new Error(`Model ${modelId} could not be declared`)
    return row
  })
}

export function deleteDeclaredModel(
  db: Database.Database,
  providerId: string,
  modelId: string
): boolean {
  const result = db
    .prepare("DELETE FROM models WHERE provider_id = ? AND model_id = ? AND source = 'declared'")
    .run(providerId, modelId)
  return result.changes > 0
}

export function countUnavailable(db: Database.Database, providerId: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS total FROM models WHERE provider_id = ? AND available = 0')
    .get(providerId) as { total: number }
  return row.total
}

export function deleteModelsForProvider(db: Database.Database, providerId: string): number {
  const result = db.prepare('DELETE FROM models WHERE provider_id = ?').run(providerId)
  return result.changes
}
