export type LlmErrorCode =
  'bad_url' | 'missing_credential' | 'http' | 'shape' | 'timeout' | 'network'

export class LlmError extends Error {
  constructor(
    message: string,
    readonly code: LlmErrorCode,
    options?: { cause?: unknown }
  ) {
    super(message, options)
    this.name = 'LlmError'
  }
}

export class ProviderHttpError extends LlmError {
  constructor(
    readonly providerId: string,
    readonly status: number,
    message: string
  ) {
    super(message, 'http')
    this.name = 'ProviderHttpError'
  }
}

export interface TokenUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

/**
 * The provider answered, but never with an object that matched the schema.
 * Usage is carried so the ledger can still record what the failed attempts cost.
 */
export class StructuredOutputError extends LlmError {
  constructor(
    message: string,
    readonly usage: TokenUsage,
    readonly latencyMs: number,
    readonly attempts: number,
    options?: { cause?: unknown }
  ) {
    super(message, 'shape', options)
    this.name = 'StructuredOutputError'
  }
}

export function describeHttpFailure(providerId: string, status: number): string {
  if (status === 401 || status === 403) return `${providerId} rejected the API key`
  if (status === 404) return `${providerId} did not recognise the endpoint or model`
  if (status === 429) return `${providerId} rate limited the request`
  if (status >= 500) return `${providerId} is unavailable right now`
  return `${providerId} returned HTTP ${status}`
}
