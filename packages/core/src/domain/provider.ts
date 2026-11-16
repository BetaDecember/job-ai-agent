import { z } from 'zod'
import { isoDateTime } from './common'

export const providerKind = z.enum(['builtin', 'custom'])
export type ProviderKind = z.infer<typeof providerKind>

export const providerAuth = z.enum(['none', 'bearer', 'header'])
export type ProviderAuth = z.infer<typeof providerAuth>

export const providerDiscovery = z.enum(['discover', 'static'])
export type ProviderDiscovery = z.infer<typeof providerDiscovery>

export const providerId = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Use lowercase letters, digits and dashes')

export const builtinProvider = z.enum(['nvidia-nim', 'openrouter'])
export type BuiltinProvider = z.infer<typeof builtinProvider>

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\])$/i

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK.test(host.trim())
}

/**
 * Providers are user-supplied URLs, so they are an SSRF surface. Only http(s)
 * is accepted, credentials belong in the vault rather than the URL, and plain
 * http is tolerated only for a local server.
 */
export function assertProviderUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Enter a valid URL')
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only http and https endpoints are supported')
  }
  if (url.username || url.password) {
    throw new Error('Credentials must not be embedded in the URL')
  }
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new Error('Plain http is allowed only for a local endpoint')
  }
  if (url.search || url.hash) {
    throw new Error('The base URL must not contain a query or fragment')
  }

  return url
}

export function isLoopbackUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return isLoopbackHost(url.hostname)
  } catch {
    return false
  }
}

export const providerBaseUrl = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .superRefine((value, ctx) => {
    try {
      assertProviderUrl(value)
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: (error as Error).message })
    }
  })

export const modelsPath = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^\/[A-Za-z0-9._~\-/]*$/, 'Use a path such as /models')
  .refine((value) => !value.split('/').includes('..'), 'The path must not contain ..')

export const providerDraft = z
  .object({
    id: providerId,
    label: z.string().trim().min(1).max(80),
    baseUrl: providerBaseUrl,
    authStyle: providerAuth,
    headerName: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z][A-Za-z0-9-]*$/, 'Use letters, digits and dashes')
      .nullable(),
    modelsPath,
    discovery: providerDiscovery
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.authStyle === 'header' && !value.headerName) {
      ctx.addIssue({
        code: 'custom',
        path: ['headerName'],
        message: 'A header name is required for header authentication'
      })
    }
    if (value.authStyle !== 'header' && value.headerName) {
      ctx.addIssue({
        code: 'custom',
        path: ['headerName'],
        message: 'A header name is only used with header authentication'
      })
    }
  })

export type ProviderDraft = z.infer<typeof providerDraft>

export const providerRecord = z
  .object({
    id: providerId,
    kind: providerKind,
    label: z.string(),
    baseUrl: z.string(),
    authStyle: providerAuth,
    headerName: z.string().nullable(),
    modelsPath: z.string(),
    discovery: providerDiscovery,
    hasCredential: z.boolean(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime
  })
  .strict()

export type ProviderRecord = z.infer<typeof providerRecord>

export const structuredOutputPath = z.enum(['json_schema', 'tool_call', 'repair', 'none'])
export type StructuredOutputPath = z.infer<typeof structuredOutputPath>

export const modelSource = z.enum(['discovered', 'declared'])
export type ModelSource = z.infer<typeof modelSource>

export const modelCapability = z
  .object({
    contextLength: z.number().int().positive().nullable(),
    supportsTools: z.boolean().nullable(),
    structuredOutput: structuredOutputPath.nullable(),
    promptPricePerMillion: z.number().nonnegative().nullable(),
    completionPricePerMillion: z.number().nonnegative().nullable(),
    modality: z.string().nullable(),
    probedAt: isoDateTime.nullable(),
    probeVersion: z.number().int().positive().nullable()
  })
  .strict()

export type ModelCapability = z.infer<typeof modelCapability>

export const modelEntry = z
  .object({
    providerId: providerId,
    modelId: z.string().min(1).max(200),
    label: z.string().nullable(),
    available: z.boolean(),
    source: modelSource,
    capability: modelCapability,
    fetchedAt: isoDateTime,
    expiresAt: isoDateTime
  })
  .strict()

export type ModelEntry = z.infer<typeof modelEntry>

export const modelsRefreshOutput = z
  .object({
    providerId: providerId,
    fetchedAt: isoDateTime,
    discovered: z.number().int().nonnegative(),
    unavailable: z.number().int().nonnegative(),
    skipped: z.boolean()
  })
  .strict()

export function normalizeModelIds(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []

  for (const value of values) {
    const id = value.trim()
    if (id === '' || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }

  return result
}

export const modelsDeclareInput = z
  .object({
    providerId,
    modelIds: z.array(z.string().trim().min(1).max(200)).min(1).max(50)
  })
  .strict()

export const modelsDeclareOutput = z
  .object({
    providerId,
    declared: z.number().int().nonnegative(),
    models: z.array(modelEntry)
  })
  .strict()

export const modelsRemoveInput = z
  .object({ providerId, modelId: z.string().trim().min(1).max(200) })
  .strict()

export const modelsRemoveOutput = z.object({ removed: z.boolean() }).strict()
