import type { FetchCallContext, HttpClient } from './http'
import type { FetchContext } from './types'

export interface SourceDeps {
  client: HttpClient
  now?: () => string
}

export function clock(now?: () => string): () => string {
  return now ?? (() => new Date().toISOString())
}

export function nowOf(context: FetchContext, deps: SourceDeps): string {
  return context.now?.() ?? clock(deps.now)()
}

export function fetchContext(context: FetchContext): FetchCallContext {
  return { signal: context.signal, minIntervalMs: context.minIntervalMs }
}
