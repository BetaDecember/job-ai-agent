import { isHttpUrl, isPrivateHostname } from '@job-ai/core'

export interface HttpResponse {
  ok: boolean
  status: number
  headers?: { get(name: string): string | null }
  body?: ReadableStream<Uint8Array> | null
  json(): Promise<unknown>
  text(): Promise<string>
}

export type FetchLike = (
  url: string,
  init?: {
    signal?: AbortSignal
    headers?: Record<string, string>
    redirect?: 'error' | 'follow' | 'manual'
  }
) => Promise<HttpResponse>

export class HttpError extends Error {
  override readonly name = 'HttpError'

  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export interface FetchCallContext {
  signal?: AbortSignal
  minIntervalMs?: number
}

export interface HttpClientOptions {
  fetch?: FetchLike
  userAgent?: string
  /** Default spacing between requests to the same host. */
  minIntervalMs?: number
  /** Global in-flight request cap. */
  maxConcurrency?: number
  /** Largest response body accepted from a connector, in bytes. */
  maxResponseBytes?: number
}

export const DEFAULT_USER_AGENT = 'JobAI/0.1 (local-first job search)'
export const DEFAULT_MIN_INTERVAL_MS = 250
export const DEFAULT_MAX_CONCURRENCY = 2
export const DEFAULT_MAX_RESPONSE_BYTES = 8 * 1024 * 1024

const SECRET_QUERY =
  /^(app_id|app_key|api_key|apikey|key|token|access_token|refresh_token|secret|client_secret|password)$/i
const MAX_ERROR_BODY_BYTES = 2_048

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(new Error('Request aborted'))
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** Error messages are persisted in search warnings, so never include secrets. */
export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw)
    for (const key of [...url.searchParams.keys()]) {
      if (SECRET_QUERY.test(key)) url.searchParams.set(key, 'redacted')
    }
    return url.toString()
  } catch {
    return raw.split('?')[0] ?? raw
  }
}

/**
 * Connectors only fetch public https endpoints. Plain http is tolerated for a
 * loopback development fixture, but never for a host on the user's LAN.
 */
function assertFetchableUrl(raw: string): void {
  if (!isHttpUrl(raw)) {
    throw new HttpError(0, `Refused a non-http URL: ${redactUrl(raw)}`)
  }

  const url = new URL(raw)
  if (url.username || url.password) {
    throw new HttpError(0, `Refused a URL with embedded credentials: ${redactUrl(raw)}`)
  }
  if (url.protocol === 'http:') {
    const loopback = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\])$/i.test(url.hostname)
    if (!loopback) {
      throw new HttpError(0, `Refused a plain-http URL: ${redactUrl(raw)}`)
    }
    return
  }
  if (isPrivateHostname(url.hostname)) {
    throw new HttpError(0, `Refused a private-network URL: ${redactUrl(raw)}`)
  }
}

async function readLimited(response: HttpResponse, limit: number): Promise<string> {
  const declared = Number(response.headers?.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > limit) {
    throw new HttpError(response.status, 'The response was larger than the allowed limit')
  }

  if (response.body) {
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > limit) {
          await reader.cancel().catch(() => undefined)
          throw new HttpError(response.status, 'The response was larger than the allowed limit')
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }

    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
  }

  const text = await response.text()
  if (Buffer.byteLength(text, 'utf8') > limit) {
    throw new HttpError(response.status, 'The response was larger than the allowed limit')
  }
  return text
}

/**
 * Small polite client: one shared per-domain spacing chain plus a global
 * concurrency cap, so a wide plan never bursts a single host.
 */
export class HttpClient {
  private readonly fetchImpl: FetchLike
  private readonly userAgent: string
  private readonly minIntervalMs: number
  private readonly maxConcurrency: number
  private readonly maxResponseBytes: number
  private readonly hostChains = new Map<string, Promise<unknown>>()
  private readonly hostLastAt = new Map<string, number>()
  private readonly waiters: (() => void)[] = []
  private active = 0

  constructor(options: HttpClientOptions = {}) {
    this.fetchImpl = options.fetch ?? ((url, init) => globalThis.fetch(url, init as RequestInit))
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS
    this.maxConcurrency = options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY
    this.maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES
  }

  async getJson(url: string, context: FetchCallContext = {}): Promise<unknown> {
    return this.request(url, context, async (response) => {
      const text = await readLimited(response, this.maxResponseBytes)
      try {
        return JSON.parse(text) as unknown
      } catch {
        throw new HttpError(response.status, `Invalid JSON from ${redactUrl(url)}`)
      }
    })
  }

  async getText(url: string, context: FetchCallContext = {}): Promise<string> {
    return this.request(url, context, (response) => readLimited(response, this.maxResponseBytes))
  }

  private async request<T>(
    url: string,
    context: FetchCallContext,
    parse: (response: HttpResponse) => Promise<T>
  ): Promise<T> {
    assertFetchableUrl(url)
    const host = hostOf(url)

    return this.schedule(host, context, async () => {
      if (context.signal?.aborted) throw new Error('Request aborted')

      await this.acquire()
      try {
        const response = await this.fetchImpl(url, {
          signal: context.signal,
          headers: {
            accept: 'application/json, text/html;q=0.9, */*;q=0.8',
            'user-agent': this.userAgent
          },
          // A redirect can point at a private host even when the first URL is
          // public. Refuse to follow any of them.
          redirect: 'error'
        })

        if (!response.ok) {
          const body = await readLimited(response, MAX_ERROR_BODY_BYTES).catch(() => '')
          throw new HttpError(
            response.status,
            `HTTP ${response.status} for ${redactUrl(url)}${body ? `: ${body.slice(0, 200)}` : ''}`
          )
        }

        return await parse(response)
      } finally {
        this.release()
      }
    })
  }

  private schedule<T>(host: string, context: FetchCallContext, task: () => Promise<T>): Promise<T> {
    const previous = this.hostChains.get(host) ?? Promise.resolve()

    const run = previous.then(async () => {
      const interval = Math.max(this.minIntervalMs, context.minIntervalMs ?? 0)
      const last = this.hostLastAt.get(host) ?? 0
      const wait = last + interval - Date.now()
      if (wait > 0) await delay(wait, context.signal)
      this.hostLastAt.set(host, Date.now())
      return task()
    })

    this.hostChains.set(
      host,
      run.then(
        () => undefined,
        () => undefined
      )
    )

    return run
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrency) {
      this.active += 1
      return Promise.resolve()
    }

    return new Promise((resolve) => {
      this.waiters.push(() => {
        this.active += 1
        resolve()
      })
    })
  }

  private release(): void {
    this.active -= 1
    const next = this.waiters.shift()
    next?.()
  }
}
