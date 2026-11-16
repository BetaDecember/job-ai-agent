import { readFileSync } from 'node:fs'
import type { FetchLike, HttpResponse } from './http'

export interface RecordedCall {
  url: string
  at: number
  headers: Record<string, string> | undefined
}

export function fixture<T = unknown>(name: string): T {
  const path = new URL(`../fixtures/${name}.json`, import.meta.url)
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

export function jsonResponse(body: unknown, status = 200): HttpResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(text) as unknown,
    text: async () => text
  }
}

export type Responder = (url: string) => unknown | Promise<unknown>

export interface FakeFetch extends FetchLike {
  calls: RecordedCall[]
}

/**
 * Deterministic offline transport. Responders receive the URL and return a
 * fixture-shaped body; returning an HttpResponse is passed through untouched.
 */
export function fakeFetch(responder: Responder): FakeFetch {
  const calls: RecordedCall[] = []

  const transport = async (
    url: string,
    init?: { signal?: AbortSignal; headers?: Record<string, string> }
  ): Promise<HttpResponse> => {
    calls.push({ url, at: Date.now(), headers: init?.headers })
    const result = await responder(url)
    if (result && typeof result === 'object' && 'ok' in result && 'status' in result) {
      return result as HttpResponse
    }
    return jsonResponse(result)
  }

  return Object.assign(transport, { calls })
}
