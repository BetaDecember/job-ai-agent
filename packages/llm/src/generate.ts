import { z } from 'zod'
import type { StructuredOutputPath } from '@job-ai/core'
import { ProviderHttpError, StructuredOutputError, type TokenUsage } from './errors'
import {
  authHeaders,
  endpointUrl,
  providerRequest,
  type ProviderCredential,
  type ProviderEndpoint
} from './openai'

export const DEFAULT_GENERATION_TIMEOUT_MS = 60_000

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type GenerationPath = Exclude<StructuredOutputPath, 'none'>

export interface GenerateStructuredOptions<T> {
  endpoint: ProviderEndpoint
  credential: ProviderCredential
  modelId: string
  messages: ChatMessage[]
  schema: z.ZodType<T>
  schemaName: string
  structuredOutput?: StructuredOutputPath | null
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export interface GenerateStructuredResult<T> {
  value: T
  path: GenerationPath
  attempts: number
  usage: TokenUsage
  latencyMs: number
}

type Json = Record<string, unknown>

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function emptyUsage(): TokenUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
}

function tokenCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value))
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0
  }
  return 0
}

function readUsage(payload: Json): TokenUsage {
  const raw = isRecord(payload.usage) ? payload.usage : {}
  const promptTokens = tokenCount(raw.prompt_tokens)
  const completionTokens = tokenCount(raw.completion_tokens)
  const totalTokens = tokenCount(raw.total_tokens) || promptTokens + completionTokens
  return { promptTokens, completionTokens, totalTokens }
}

function addUsage(target: TokenUsage, source: TokenUsage): void {
  target.promptTokens += source.promptTokens
  target.completionTokens += source.completionTokens
  target.totalTokens += source.totalTokens
}

function contentText(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null

  const parts: string[] = []
  for (const part of content) {
    if (typeof part === 'string') parts.push(part)
    else if (isRecord(part) && typeof part.text === 'string') parts.push(part.text)
  }
  return parts.join('')
}

function parseJsonText(raw: string): unknown {
  let text = raw.trim()
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  }

  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first >= 0 && last > first) text = text.slice(first, last + 1)

  return JSON.parse(text)
}

function extractRawText(payload: Json, mode: GenerationPath): string | null {
  const choices = Array.isArray(payload.choices) ? payload.choices : []
  const first = isRecord(choices[0]) ? choices[0] : null
  if (!first) return null

  if (mode === 'tool_call') {
    const message = isRecord(first.message) ? first.message : {}
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : []
    const call = isRecord(calls[0]) ? calls[0] : null
    const fn = call && isRecord(call.function) ? call.function : null
    if (fn) {
      if (typeof fn.arguments === 'string') return fn.arguments
      if (isRecord(fn.arguments)) return JSON.stringify(fn.arguments)
    }

    const legacy = isRecord(message.function_call) ? message.function_call : null
    if (legacy) {
      if (typeof legacy.arguments === 'string') return legacy.arguments
      if (isRecord(legacy.arguments)) return JSON.stringify(legacy.arguments)
    }
    return null
  }

  const message = isRecord(first.message) ? first.message : {}
  return contentText(message.content)
}

function parseWithSchema<T>(schema: z.ZodType<T>, raw: string): T {
  return schema.parse(parseJsonText(raw))
}

function rungsFor(path: StructuredOutputPath | null | undefined): GenerationPath[] {
  if (path === 'json_schema') return ['json_schema', 'tool_call', 'repair']
  if (path === 'tool_call') return ['tool_call', 'repair']
  if (path === 'repair') return ['repair']
  if (path === 'none') {
    throw new StructuredOutputError(
      'This model does not support structured output',
      emptyUsage(),
      0,
      0
    )
  }
  return ['json_schema', 'tool_call', 'repair']
}

function jsonSchemaOf<T>(schema: z.ZodType<T>): Json {
  const generated = z.toJSONSchema(schema) as Json
  const { $schema: _schema, ...rest } = generated
  return rest
}

function repairInstruction(schemaName: string, jsonSchema: Json): ChatMessage {
  return {
    role: 'system',
    content:
      `Return only one JSON object that validates against the schema "${schemaName}". ` +
      'No prose, no markdown fences. Use only facts present in the supplied material.\n' +
      `Schema: ${JSON.stringify(jsonSchema)}`
  }
}

function bodyFor<T>(
  options: GenerateStructuredOptions<T>,
  mode: GenerationPath,
  messages: ChatMessage[],
  jsonSchema: Json
): Json {
  const body: Json = {
    model: options.modelId,
    messages,
    temperature: options.temperature ?? 0
  }

  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens

  if (mode === 'json_schema') {
    body.response_format = {
      type: 'json_schema',
      json_schema: {
        name: options.schemaName,
        strict: true,
        schema: jsonSchema
      }
    }
  }

  if (mode === 'tool_call') {
    body.tools = [
      {
        type: 'function',
        function: {
          name: options.schemaName,
          description: 'Return the structured analysis.',
          parameters: jsonSchema
        }
      }
    ]
    body.tool_choice = { type: 'function', function: { name: options.schemaName } }
  }

  return body
}

function describeSchemaFailure(cause: unknown): string {
  if (cause instanceof z.ZodError) {
    const issue = cause.issues[0]
    return issue ? `${issue.path.join('.') || 'value'}: ${issue.message}` : 'invalid shape'
  }
  return cause instanceof Error ? cause.message : 'invalid JSON'
}

/**
 * The structured-output ladder: native json_schema, then a forced tool call,
 * then plain text with one repair attempt. A provider that rejects a mode with
 * 400/415/422 advances the ladder; a provider failure does not.
 */
export async function generateStructured<T>(
  options: GenerateStructuredOptions<T>
): Promise<GenerateStructuredResult<T>> {
  const messages = options.messages.map((message) => ({ ...message }))
  const jsonSchema = jsonSchemaOf(options.schema)
  const rungs = rungsFor(options.structuredOutput)
  const usage = emptyUsage()
  const started = Date.now()

  let attempts = 0
  let lastFailure = 'no response'

  for (const mode of rungs) {
    let currentMessages =
      mode === 'repair'
        ? [repairInstruction(options.schemaName, jsonSchema), ...messages]
        : messages
    let repaired = false

    while (true) {
      attempts += 1
      const response = await providerRequest(
        endpointUrl(options.endpoint, '/chat/completions'),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...authHeaders(options.endpoint, options.credential)
          },
          body: JSON.stringify(bodyFor(options, mode, currentMessages, jsonSchema))
        },
        {
          fetchImpl: options.fetchImpl,
          timeoutMs: options.timeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS
        }
      )

      if (!response.ok) {
        if ([400, 415, 422].includes(response.status) && mode !== 'repair') {
          lastFailure = `${options.endpoint.id} rejected ${mode}`
          break
        }
        throw new ProviderHttpError(
          options.endpoint.id,
          response.status,
          `${options.endpoint.id} returned HTTP ${response.status}`
        )
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch (cause) {
        lastFailure = 'the provider returned invalid JSON'
        lastFailure = `${lastFailure}: ${cause instanceof Error ? cause.message : 'parse error'}`
        break
      }

      const record = isRecord(payload) ? payload : {}
      addUsage(usage, readUsage(record))
      const raw = extractRawText(record, mode)

      if (raw !== null) {
        try {
          const value = parseWithSchema(options.schema, raw)
          return {
            value,
            path: mode,
            attempts,
            usage,
            latencyMs: Date.now() - started
          }
        } catch (cause) {
          lastFailure = describeSchemaFailure(cause)

          if (mode === 'repair' && !repaired) {
            repaired = true
            currentMessages = [
              ...currentMessages,
              { role: 'assistant', content: raw.slice(0, 4000) },
              {
                role: 'user',
                content:
                  `That response was rejected (${lastFailure}). ` +
                  'Return only a corrected JSON object. Do not add commentary.'
              }
            ]
            continue
          }
        }
      } else {
        lastFailure = `the ${mode} response contained no JSON`
        if (mode === 'repair' && !repaired) {
          repaired = true
          currentMessages = [
            ...currentMessages,
            {
              role: 'user',
              content:
                'Return only one JSON object matching the schema. Do not add commentary or fences.'
            }
          ]
          continue
        }
      }

      break
    }
  }

  throw new StructuredOutputError(
    `The model did not return valid structured output after ${attempts} attempt${
      attempts === 1 ? '' : 's'
    } (${lastFailure})`,
    usage,
    Date.now() - started,
    attempts
  )
}
