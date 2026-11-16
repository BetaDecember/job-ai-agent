import { assertProviderUrl, type StructuredOutputPath } from '@job-ai/core'
import { describeHttpFailure, LlmError, ProviderHttpError } from './errors'

export const DEFAULT_TIMEOUT_MS = 20_000
export const MODELS_TTL_MS = 24 * 60 * 60 * 1000
export const PROBE_VERSION = 1

export interface ProviderEndpoint {
  id: string
  baseUrl: string
  authStyle: 'none' | 'bearer' | 'header'
  headerName: string | null
  modelsPath: string
}

export interface ProviderCredential {
  apiKey: string | null
}

export interface RequestOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export interface NormalizedModel {
  modelId: string
  label: string | null
  contextLength: number | null
  promptPricePerMillion: number | null
  completionPricePerMillion: number | null
  modality: string | null
  raw: unknown
}

export interface ProbeResult {
  structuredOutput: Exclude<StructuredOutputPath, 'none'>
  supportsTools: boolean | null
  probedAt: string
  probeVersion: number
}

type Json = Record<string, unknown>

const MAX_PROVIDER_RESPONSE_BYTES = 8 * 1024 * 1024
const HEADER_NAME = /^[A-Za-z][A-Za-z0-9-]*$/
const FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'upgrade',
  'cookie',
  'set-cookie'
])

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readPath(value: Json, ...path: string[]): unknown {
  let cursor: unknown = value
  for (const key of path) {
    if (!isRecord(cursor)) return undefined
    cursor = cursor[key]
  }
  return cursor
}

export function authHeaders(
  endpoint: ProviderEndpoint,
  credential: ProviderCredential,
  options: { required?: boolean } = {}
): Record<string, string> {
  if (endpoint.authStyle === 'none') return {}

  const key = credential.apiKey?.trim()
  if (!key) {
    if (options.required === false) return {}
    throw new LlmError(`No API key is stored for ${endpoint.id}`, 'missing_credential')
  }

  if (endpoint.authStyle === 'bearer') {
    return { Authorization: `Bearer ${key}` }
  }

  const header = endpoint.headerName?.trim() || 'Authorization'
  if (!HEADER_NAME.test(header) || FORBIDDEN_HEADERS.has(header.toLowerCase())) {
    throw new LlmError('The provider authentication header name is invalid', 'shape')
  }
  return { [header]: key }
}

export function endpointUrl(endpoint: ProviderEndpoint, path: string): string {
  assertProviderUrl(endpoint.baseUrl)
  const base = endpoint.baseUrl.replace(/\/+$/, '')
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

async function readLimited(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > MAX_PROVIDER_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw new LlmError('The provider returned a response that was too large', 'shape')
  }

  if (!response.body) {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > MAX_PROVIDER_RESPONSE_BYTES) {
      throw new LlmError('The provider returned a response that was too large', 'shape')
    }
    return text
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_PROVIDER_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new LlmError('The provider returned a response that was too large', 'shape')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))))
}

export async function providerRequest(
  url: string,
  init: RequestInit,
  options: RequestOptions
): Promise<Response> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const response = await (options.fetchImpl ?? fetch)(url, {
      ...init,
      redirect: 'error',
      signal: controller.signal
    })

    // Buffer successful bodies behind a hard cap. Error bodies are never
    // parsed, so a huge 4xx/5xx page cannot exhaust memory either.
    if (!response.ok) return response
    if (response.status === 204 || response.status === 205) return response
    const text = await readLimited(response)
    const headers = new Headers(response.headers)
    headers.delete('content-encoding')
    headers.delete('content-length')
    headers.delete('transfer-encoding')
    return new Response(text, {
      status: response.status,
      statusText: response.statusText,
      headers
    })
  } catch (error) {
    if (error instanceof LlmError) throw error
    if (controller.signal.aborted) {
      throw new LlmError('The provider took too long to answer', 'timeout', { cause: error })
    }
    throw new LlmError('The provider could not be reached', 'network', { cause: error })
  } finally {
    clearTimeout(timeout)
  }
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = toNumber(value)
    if (parsed !== null) return parsed
  }
  return null
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

function perMillion(value: unknown): number | null {
  const parsed = toNumber(value)
  if (parsed === null) return null
  if (parsed < 0) return null
  return parsed * 1_000_000
}

export function extractRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload

  if (isRecord(payload)) {
    for (const key of ['data', 'models', 'result', 'items']) {
      const candidate = payload[key]
      if (Array.isArray(candidate)) return candidate
    }
  }

  throw new LlmError('The provider returned an unrecognised model list', 'shape')
}

export function normalizeModel(row: unknown): NormalizedModel | null {
  if (!isRecord(row)) return null

  const modelId = firstString(
    row.id,
    row.model,
    row.name,
    row.slug,
    row.model_id,
    readPath(row, 'model', 'id')
  )
  if (!modelId) return null

  const contextLength = firstNumber(
    row.context_length,
    row.context_window,
    row.max_context_length,
    row.max_model_len,
    readPath(row, 'top_provider', 'context_length'),
    readPath(row, 'limit', 'context')
  )

  const promptPricePerMillion =
    firstNumber(row.input_price_per_million, row.prompt_price_per_million) ??
    perMillion(readPath(row, 'pricing', 'prompt')) ??
    perMillion(readPath(row, 'pricing', 'input'))

  const completionPricePerMillion =
    firstNumber(row.output_price_per_million, row.completion_price_per_million) ??
    perMillion(readPath(row, 'pricing', 'completion')) ??
    perMillion(readPath(row, 'pricing', 'output'))

  const modalities = Array.isArray(row.input_modalities)
    ? row.input_modalities.filter((entry): entry is string => typeof entry === 'string')
    : []

  const modality =
    firstString(row.modality, readPath(row, 'architecture', 'modality')) ??
    (modalities.length > 0 ? `${modalities.join('+')}->text` : null)

  return {
    modelId,
    label: firstString(row.name, row.display_name, row.label)?.slice(0, 160) ?? null,
    contextLength: contextLength !== null && contextLength > 0 ? Math.round(contextLength) : null,
    promptPricePerMillion,
    completionPricePerMillion,
    modality,
    raw: row
  }
}

export async function listModels(
  endpoint: ProviderEndpoint,
  credential: ProviderCredential,
  options: RequestOptions = {}
): Promise<NormalizedModel[]> {
  const response = await providerRequest(
    endpointUrl(endpoint, endpoint.modelsPath),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...authHeaders(endpoint, credential, { required: false })
      }
    },
    options
  )

  if ((response.status === 401 || response.status === 403) && !credential.apiKey) {
    throw new LlmError(`${endpoint.id} requires an API key to list models`, 'missing_credential')
  }

  if (!response.ok) {
    throw new ProviderHttpError(
      endpoint.id,
      response.status,
      describeHttpFailure(endpoint.id, response.status)
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch (error) {
    throw new LlmError('The provider returned invalid JSON', 'shape', { cause: error })
  }

  const seen = new Map<string, NormalizedModel>()
  for (const row of extractRows(payload)) {
    const model = normalizeModel(row)
    if (model) seen.set(model.modelId, model)
  }

  return [...seen.values()]
}

const PROBE_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false
} as const

function probeBody(modelId: string, mode: 'both' | 'schema' | 'tools' | 'plain'): Json {
  const body: Json = {
    model: modelId,
    messages: [{ role: 'user', content: 'Return {"ok":true} and nothing else.' }],
    max_tokens: 1
  }

  if (mode === 'both' || mode === 'schema') {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: 'probe', strict: true, schema: PROBE_SCHEMA }
    }
  }

  if (mode === 'both' || mode === 'tools') {
    body.tools = [
      {
        type: 'function',
        function: {
          name: 'probe',
          description: 'Report readiness.',
          parameters: PROBE_SCHEMA
        }
      }
    ]
    body.tool_choice = { type: 'function', function: { name: 'probe' } }
  }

  return body
}

async function attempt(
  endpoint: ProviderEndpoint,
  credential: ProviderCredential,
  modelId: string,
  mode: 'both' | 'schema' | 'tools' | 'plain',
  options: RequestOptions
): Promise<boolean> {
  const response = await providerRequest(
    endpointUrl(endpoint, '/chat/completions'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...authHeaders(endpoint, credential)
      },
      body: JSON.stringify(probeBody(modelId, mode))
    },
    options
  )

  if (response.ok) return true
  if ([400, 415, 422].includes(response.status)) return false
  throw new ProviderHttpError(
    endpoint.id,
    response.status,
    describeHttpFailure(endpoint.id, response.status)
  )
}

/**
 * Capability is measured, never inferred from a name. Each step is a one-token
 * call, so the probe is cheap enough to run on selection and cache by version.
 */
export async function probeModel(
  endpoint: ProviderEndpoint,
  credential: ProviderCredential,
  modelId: string,
  options: RequestOptions = {}
): Promise<ProbeResult> {
  const base = {
    probedAt: new Date().toISOString(),
    probeVersion: PROBE_VERSION
  }

  if (await attempt(endpoint, credential, modelId, 'both', options)) {
    return { ...base, structuredOutput: 'json_schema', supportsTools: true }
  }

  const schemaOnly = await attempt(endpoint, credential, modelId, 'schema', options)
  const toolsOnly = await attempt(endpoint, credential, modelId, 'tools', options)

  if (schemaOnly) {
    return { ...base, structuredOutput: 'json_schema', supportsTools: toolsOnly }
  }
  if (toolsOnly) {
    return { ...base, structuredOutput: 'tool_call', supportsTools: true }
  }
  if (await attempt(endpoint, credential, modelId, 'plain', options)) {
    return { ...base, structuredOutput: 'repair', supportsTools: false }
  }

  throw new LlmError('The model did not answer a minimal probe', 'shape')
}
