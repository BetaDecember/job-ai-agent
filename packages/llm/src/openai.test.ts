import { describe, expect, it } from 'vitest'
import { LlmError, ProviderHttpError } from './errors'
import { authHeaders, endpointUrl, listModels, probeModel, type ProviderEndpoint } from './openai'

const nim: ProviderEndpoint = {
  id: 'nvidia-nim',
  baseUrl: 'https://integrate.api.nvidia.com/v1',
  authStyle: 'bearer',
  headerName: null,
  modelsPath: '/models'
}

const local: ProviderEndpoint = {
  id: 'lm-studio',
  baseUrl: 'http://127.0.0.1:1234/v1',
  authStyle: 'none',
  headerName: null,
  modelsPath: '/models'
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function stubFetch(handler: (url: string, init: RequestInit, call: number) => Response) {
  const calls: Array<{
    url: string
    body: Record<string, unknown> | null
    headers: Record<string, string>
  }> = []
  const impl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({
      url,
      headers,
      body:
        typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
    })
    return handler(url, init, calls.length)
  }) as typeof fetch
  return { impl, calls }
}

describe('endpoint urls', () => {
  it('joins the base url and the models path', () => {
    expect(endpointUrl(nim, '/models')).toBe('https://integrate.api.nvidia.com/v1/models')
  })

  it('tolerates a trailing slash', () => {
    expect(endpointUrl({ ...local, baseUrl: 'http://127.0.0.1:1234/v1/' }, '/models')).toBe(
      'http://127.0.0.1:1234/v1/models'
    )
  })

  it('rejects plain http to a remote host', () => {
    expect(() => endpointUrl({ ...local, baseUrl: 'http://example.com/v1' }, '/models')).toThrow()
  })

  it('rejects non-http schemes', () => {
    expect(() => endpointUrl({ ...local, baseUrl: 'file:///etc/passwd' }, '/models')).toThrow()
  })
})

describe('auth headers', () => {
  it('uses a bearer token', () => {
    expect(authHeaders(nim, { apiKey: 'nvapi-1' })).toEqual({ Authorization: 'Bearer nvapi-1' })
  })

  it('uses a custom header', () => {
    expect(
      authHeaders({ ...local, authStyle: 'header', headerName: 'X-Api-Key' }, { apiKey: 'abc' })
    ).toEqual({ 'X-Api-Key': 'abc' })
  })

  it('sends nothing when the provider needs no auth', () => {
    expect(authHeaders(local, { apiKey: null })).toEqual({})
  })

  it('refuses to call a keyed provider without a key', () => {
    expect(() => authHeaders(nim, { apiKey: null })).toThrow(LlmError)
    try {
      authHeaders(nim, { apiKey: '  ' })
    } catch (error) {
      expect((error as LlmError).code).toBe('missing_credential')
    }
  })
})

describe('model discovery', () => {
  it('reads OpenRouter metadata, including per-token pricing', async () => {
    const { impl } = stubFetch(() =>
      json({
        data: [
          {
            id: 'anthropic/claude-x',
            name: 'Claude X',
            context_length: 200000,
            pricing: { prompt: '0.000003', completion: '0.000015' },
            architecture: { modality: 'text->text' }
          }
        ]
      })
    )

    const models = await listModels(nim, { apiKey: 'k' }, { fetchImpl: impl })
    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({
      modelId: 'anthropic/claude-x',
      label: 'Claude X',
      contextLength: 200000,
      promptPricePerMillion: 3,
      completionPricePerMillion: 15,
      modality: 'text->text'
    })
  })

  it('reads a bare array and leaves unknown fields null', async () => {
    const { impl } = stubFetch(() => json([{ id: 'meta/llama-3.1-8b-instruct' }]))
    const models = await listModels(nim, { apiKey: 'k' }, { fetchImpl: impl })
    expect(models[0]).toMatchObject({
      modelId: 'meta/llama-3.1-8b-instruct',
      contextLength: null,
      promptPricePerMillion: null,
      completionPricePerMillion: null
    })
  })

  it('skips malformed entries instead of failing the refresh', async () => {
    const { impl } = stubFetch(() =>
      json([{ nope: true }, { id: 'good' }, null, { id: 42 }, 'string'])
    )
    const models = await listModels(nim, { apiKey: 'k' }, { fetchImpl: impl })
    expect(models.map((model) => model.modelId)).toEqual(['good'])
  })

  it('deduplicates repeated ids', async () => {
    const { impl } = stubFetch(() =>
      json([
        { id: 'a', name: 'first' },
        { id: 'a', name: 'second' }
      ])
    )
    const models = await listModels(nim, { apiKey: 'k' }, { fetchImpl: impl })
    expect(models).toHaveLength(1)
    expect(models[0]?.label).toBe('second')
  })

  it('rejects an unrecognised payload', async () => {
    const { impl } = stubFetch(() => json({ unexpected: true }))
    await expect(listModels(nim, { apiKey: 'k' }, { fetchImpl: impl })).rejects.toBeInstanceOf(
      LlmError
    )
  })

  it('surfaces an auth failure as a typed error', async () => {
    const { impl } = stubFetch(() => json({ error: 'nope' }, 401))
    await expect(listModels(nim, { apiKey: 'bad' }, { fetchImpl: impl })).rejects.toMatchObject({
      name: 'ProviderHttpError',
      status: 401
    })
  })

  it('sends the credential header but never the model list', async () => {
    const { impl, calls } = stubFetch(() => json([]))
    await listModels(nim, { apiKey: 'nvapi-secret' }, { fetchImpl: impl })
    expect(calls[0]?.headers['Authorization']).toBe('Bearer nvapi-secret')
    expect(calls[0]?.url).toBe('https://integrate.api.nvidia.com/v1/models')
  })
})

describe('authentication headers', () => {
  it('refuses header names that could inject a second header', () => {
    expect(() =>
      authHeaders(
        { ...nim, authStyle: 'header', headerName: 'X-Api-Key\r\nInjected: yes' },
        { apiKey: 'secret' }
      )
    ).toThrow(LlmError)
    expect(() =>
      authHeaders({ ...nim, authStyle: 'header', headerName: 'Host' }, { apiKey: 'secret' })
    ).toThrow(/invalid/)
  })

  it('sends a valid custom header', () => {
    expect(
      authHeaders({ ...nim, authStyle: 'header', headerName: 'X-Api-Key' }, { apiKey: 'secret' })
    ).toEqual({ 'X-Api-Key': 'secret' })
  })
})

describe('capability probe', () => {
  it('reports json_schema and tool support from one call', async () => {
    const { impl, calls } = stubFetch(() => json({ choices: [] }))
    const result = await probeModel(nim, { apiKey: 'k' }, 'model-a', { fetchImpl: impl })
    expect(result.structuredOutput).toBe('json_schema')
    expect(result.supportsTools).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body?.['max_tokens']).toBe(1)
  })

  it('falls back to schema-only when tools are rejected', async () => {
    const { impl, calls } = stubFetch((_url, init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      return 'tools' in body ? json({ error: 'unsupported' }, 400) : json({ choices: [] })
    })
    const result = await probeModel(nim, { apiKey: 'k' }, 'model-b', { fetchImpl: impl })
    expect(result.structuredOutput).toBe('json_schema')
    expect(result.supportsTools).toBe(false)
    expect(calls.length).toBeGreaterThanOrEqual(2)
  })

  it('falls back to tool_call when json_schema is rejected', async () => {
    const { impl } = stubFetch((_url, init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      return 'response_format' in body ? json({ error: 'unsupported' }, 400) : json({ choices: [] })
    })
    const result = await probeModel(nim, { apiKey: 'k' }, 'model-c', { fetchImpl: impl })
    expect(result.structuredOutput).toBe('tool_call')
    expect(result.supportsTools).toBe(true)
  })

  it('falls back to plain text when no structured path works', async () => {
    const { impl } = stubFetch((_url, init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      return 'response_format' in body || 'tools' in body
        ? json({ error: 'unsupported' }, 400)
        : json({ choices: [] })
    })
    const result = await probeModel(nim, { apiKey: 'k' }, 'model-d', { fetchImpl: impl })
    expect(result.structuredOutput).toBe('repair')
    expect(result.supportsTools).toBe(false)
  })

  it('propagates a rate limit immediately', async () => {
    const { impl } = stubFetch(() => json({ error: 'slow down' }, 429))
    await expect(
      probeModel(nim, { apiKey: 'k' }, 'model-e', { fetchImpl: impl })
    ).rejects.toBeInstanceOf(ProviderHttpError)
  })
})
