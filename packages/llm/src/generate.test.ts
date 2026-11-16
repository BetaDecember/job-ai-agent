import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ProviderHttpError, StructuredOutputError } from './errors'
import { generateStructured, type ChatMessage } from './generate'
import type { ProviderEndpoint } from './openai'

const endpoint: ProviderEndpoint = {
  id: 'mock',
  baseUrl: 'https://mock.test/v1',
  authStyle: 'bearer',
  headerName: null,
  modelsPath: '/models'
}

const schema = z
  .object({
    score: z.number().int().min(0).max(100),
    rationale: z.string().min(1)
  })
  .strict()

const messages: ChatMessage[] = [
  { role: 'system', content: 'You are a careful analyst.' },
  { role: 'user', content: 'Score this job.' }
]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function completion(
  content: string,
  usage = { prompt_tokens: 10, completion_tokens: 5 }
): Response {
  return json({ choices: [{ message: { content } }], usage })
}

function toolCompletion(argumentsText: string): Response {
  return json({
    choices: [
      {
        message: {
          content: null,
          tool_calls: [
            {
              type: 'function',
              function: { name: 'job_match_analysis', arguments: argumentsText }
            }
          ]
        }
      }
    ],
    usage: { prompt_tokens: 12, completion_tokens: 6 }
  })
}

function stubFetch(handler: (call: number, body: Record<string, unknown>) => Response) {
  const calls: Array<{ body: Record<string, unknown>; headers: Record<string, string> }> = []
  const impl = (async (_input: string | URL | Request, init: RequestInit = {}) => {
    const body =
      typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ body, headers })
    return handler(calls.length, body)
  }) as typeof fetch
  return { impl, calls }
}

const valid = JSON.stringify({ score: 82, rationale: 'Strong overlap.' })

describe('generateStructured', () => {
  it('uses native json_schema first and reports usage', async () => {
    const { impl, calls } = stubFetch(() => completion(valid))
    const result = await generateStructured({
      endpoint,
      credential: { apiKey: 'k' },
      modelId: 'mock-1',
      messages,
      schema,
      schemaName: 'job_match_analysis',
      structuredOutput: 'json_schema',
      fetchImpl: impl
    })

    expect(result.value).toEqual({ score: 82, rationale: 'Strong overlap.' })
    expect(result.path).toBe('json_schema')
    expect(result.attempts).toBe(1)
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body.response_format).toMatchObject({
      type: 'json_schema',
      json_schema: { name: 'job_match_analysis', strict: true }
    })
    expect(calls[0]?.headers.Authorization).toBe('Bearer k')
  })

  it('falls back to a forced tool call when the provider rejects json_schema', async () => {
    const { impl, calls } = stubFetch((call) =>
      call === 1 ? json({ error: 'unsupported' }, 400) : toolCompletion(valid)
    )

    const result = await generateStructured({
      endpoint,
      credential: { apiKey: 'k' },
      modelId: 'mock-1',
      messages,
      schema,
      schemaName: 'job_match_analysis',
      structuredOutput: 'json_schema',
      fetchImpl: impl
    })

    expect(result.path).toBe('tool_call')
    expect(result.attempts).toBe(2)
    expect(calls[1]?.body.response_format).toBeUndefined()
    expect(calls[1]?.body.tool_choice).toMatchObject({
      type: 'function',
      function: { name: 'job_match_analysis' }
    })
    expect(result.usage.totalTokens).toBe(18)
  })

  it('repairs a schema-invalid response once in repair mode', async () => {
    const { impl, calls } = stubFetch((call) =>
      call === 1 ? completion(JSON.stringify({ score: 120, rationale: '' })) : completion(valid)
    )

    const result = await generateStructured({
      endpoint,
      credential: { apiKey: 'k' },
      modelId: 'mock-1',
      messages,
      schema,
      schemaName: 'job_match_analysis',
      structuredOutput: 'repair',
      fetchImpl: impl
    })

    expect(result.path).toBe('repair')
    expect(result.attempts).toBe(2)
    expect(calls[1]?.body.messages).toHaveLength(5)
    const repairMessages = calls[1]?.body.messages as Array<{ role: string; content: string }>
    expect(repairMessages[3]?.role).toBe('assistant')
    expect(repairMessages[4]?.content).toContain('rejected')
  })

  it('repairs prose with no JSON once in repair mode', async () => {
    const { impl, calls } = stubFetch((call) =>
      call === 1 ? completion('This role looks like a good fit.') : completion(valid)
    )

    const result = await generateStructured({
      endpoint,
      credential: { apiKey: 'k' },
      modelId: 'mock-1',
      messages,
      schema,
      schemaName: 'job_match_analysis',
      structuredOutput: 'repair',
      fetchImpl: impl
    })

    expect(result.path).toBe('repair')
    expect(result.attempts).toBe(2)
    expect(calls[1]?.body.messages).toHaveLength(5)
  })

  it('throws a structured-output error with usage after the ladder is exhausted', async () => {
    const { impl } = stubFetch(() => completion('still not json'))

    const failure = await generateStructured({
      endpoint,
      credential: { apiKey: 'k' },
      modelId: 'mock-1',
      messages,
      schema,
      schemaName: 'job_match_analysis',
      structuredOutput: 'repair',
      fetchImpl: impl
    }).catch((cause: unknown) => cause)

    expect(failure).toBeInstanceOf(StructuredOutputError)
    const error = failure as StructuredOutputError
    expect(error.attempts).toBe(2)
    expect(error.usage.promptTokens).toBe(20)
    expect(error.usage.completionTokens).toBe(10)
    expect(error.message).toContain('did not return valid structured output')
  })

  it('propagates provider failures without trying another rung', async () => {
    const { impl, calls } = stubFetch(() => json({ error: 'boom' }, 500))

    await expect(
      generateStructured({
        endpoint,
        credential: { apiKey: 'k' },
        modelId: 'mock-1',
        messages,
        schema,
        schemaName: 'job_match_analysis',
        structuredOutput: 'json_schema',
        fetchImpl: impl
      })
    ).rejects.toBeInstanceOf(ProviderHttpError)

    expect(calls).toHaveLength(1)
  })

  it('refuses a model with no structured-output path', async () => {
    const { impl, calls } = stubFetch(() => completion(valid))

    await expect(
      generateStructured({
        endpoint,
        credential: { apiKey: 'k' },
        modelId: 'mock-1',
        messages,
        schema,
        schemaName: 'job_match_analysis',
        structuredOutput: 'none',
        fetchImpl: impl
      })
    ).rejects.toBeInstanceOf(StructuredOutputError)

    expect(calls).toHaveLength(0)
  })
})
