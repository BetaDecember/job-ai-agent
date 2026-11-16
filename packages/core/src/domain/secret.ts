import { z } from 'zod'
import { isoDateTime } from './common'
import { providerId } from './provider'

export const secretProvider = providerId

export type SecretProvider = z.infer<typeof secretProvider>

export const secretLabel = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9._-]+$/, 'Use lowercase letters, digits, dots, dashes or underscores')

export const secretWrite = z
  .object({
    provider: secretProvider,
    label: secretLabel,
    value: z.string().min(1).max(8192)
  })
  .strict()

export type SecretWrite = z.infer<typeof secretWrite>

export const secretSummary = z
  .object({
    provider: secretProvider,
    label: secretLabel,
    updatedAt: isoDateTime
  })
  .strict()

export type SecretSummary = z.infer<typeof secretSummary>
