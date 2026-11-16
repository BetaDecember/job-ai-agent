import { describe, expect, it } from 'vitest'
import { HttpClient, HttpError } from './http'
import { fakeFetch, jsonResponse } from './test-support'

describe('HttpClient', () => {
  it('spaces requests to the same host', async () => {
    const transport = fakeFetch(() => ({ ok: true }))
    const client = new HttpClient({ fetch: transport, minIntervalMs: 50 })

    await client.getJson('https://example.com/one')
    await client.getJson('https://example.com/two')

    const [first, second] = transport.calls
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThanOrEqual(40)
  })

  it('caps concurrent requests across hosts', async () => {
    let active = 0
    let maxActive = 0
    const transport = fakeFetch(async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 20))
      active -= 1
      return { ok: true }
    })
    const client = new HttpClient({ fetch: transport, minIntervalMs: 0, maxConcurrency: 2 })

    await Promise.all([
      client.getJson('https://a.example/one'),
      client.getJson('https://b.example/two'),
      client.getJson('https://c.example/three'),
      client.getJson('https://d.example/four')
    ])

    expect(maxActive).toBe(2)
    expect(transport.calls).toHaveLength(4)
  })

  it('sends a descriptive user agent', async () => {
    const transport = fakeFetch(() => ({}))
    const client = new HttpClient({ fetch: transport, userAgent: 'JobAI/test', minIntervalMs: 0 })

    await client.getJson('https://example.com/jobs')

    expect(transport.calls[0]?.headers?.['user-agent']).toBe('JobAI/test')
    expect(transport.calls[0]?.headers?.accept).toContain('application/json')
  })

  it('raises HttpError with status and a body excerpt', async () => {
    const transport = fakeFetch(() => jsonResponse({ message: 'rate limited' }, 429))
    const client = new HttpClient({ fetch: transport, minIntervalMs: 0 })

    const failure = client.getJson('https://example.com/jobs')

    await expect(failure).rejects.toBeInstanceOf(HttpError)
    await expect(failure).rejects.toMatchObject({ status: 429 })
    await expect(failure).rejects.toThrow(/rate limited/)
  })

  it('refuses to call the network when the signal is already aborted', async () => {
    const transport = fakeFetch(() => ({}))
    const client = new HttpClient({ fetch: transport, minIntervalMs: 0 })
    const controller = new AbortController()
    controller.abort()

    await expect(
      client.getJson('https://example.com/jobs', { signal: controller.signal })
    ).rejects.toThrow('Request aborted')
    expect(transport.calls).toHaveLength(0)
  })

  it('refuses private hosts and plain http', async () => {
    const transport = fakeFetch(() => ({}))
    const client = new HttpClient({ fetch: transport, minIntervalMs: 0 })

    await expect(client.getJson('https://127.0.0.1/admin')).rejects.toThrow(/private-network/)
    await expect(client.getJson('https://192.168.1.10/admin')).rejects.toThrow(/private-network/)
    await expect(client.getJson('http://example.com/jobs')).rejects.toThrow(/plain-http/)
    await expect(client.getJson('file:///etc/passwd')).rejects.toThrow(/non-http/)
    await expect(client.getJson('https://user:pass@example.com/jobs')).rejects.toThrow(
      /embedded credentials/
    )
    expect(transport.calls).toHaveLength(0)
  })

  it('redacts credential query parameters from error messages', async () => {
    const transport = fakeFetch(() => jsonResponse({ message: 'bad key' }, 401))
    const client = new HttpClient({ fetch: transport, minIntervalMs: 0 })
    const failure = client.getJson(
      'https://api.adzuna.com/v1/api/jobs/us/search/1?app_id=public-id&app_key=super-secret'
    )

    await expect(failure).rejects.toBeInstanceOf(HttpError)
    await expect(failure).rejects.toThrow(/app_key=redacted/)
    await expect(failure).rejects.not.toThrow(/super-secret/)
  })

  it('rejects a response larger than the configured cap', async () => {
    const transport = fakeFetch(() => jsonResponse({ body: 'x'.repeat(500) }))
    const client = new HttpClient({ fetch: transport, minIntervalMs: 0, maxResponseBytes: 100 })

    await expect(client.getJson('https://example.com/jobs')).rejects.toThrow(/larger than/)
  })
})
