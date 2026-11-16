import { z } from 'zod'
import { agentRole } from '@job-ai/core'

export const modelAssignment = z.record(agentRole, z.string().min(1))
export type ModelAssignment = z.infer<typeof modelAssignment>

export * from './errors'
export * from './generate'
export * from './openai'

export {
  agentRole,
  agentRoleLabel,
  builtinProvider,
  providerId,
  structuredOutputPath,
  type AgentRole,
  type BuiltinProvider,
  type ModelCapability,
  type ModelEntry,
  type ProviderAuth,
  type ProviderDiscovery,
  type StructuredOutputPath
} from '@job-ai/core'

export type ProviderId = string
