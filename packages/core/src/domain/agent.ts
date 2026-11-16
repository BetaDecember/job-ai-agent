import { z } from 'zod'
import { isoDateTime } from './common'

export const agentRole = z.enum(['scout', 'analyst', 'tailor', 'writer', 'copilot'])
export type AgentRole = z.infer<typeof agentRole>

export const agentRoleLabel: Record<AgentRole, string> = {
  scout: 'Scout',
  analyst: 'Analyst',
  tailor: 'Tailor',
  writer: 'Writer',
  copilot: 'Copilot'
}

/**
 * A role bound to one model. The binding is keyed by `role`; `provider_id` and
 * `model_id` must reference a cached model row, so a deleted provider cannot
 * leave a dangling assignment behind.
 */
export const assignmentRecord = z.object({
  role: agentRole,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  updatedAt: isoDateTime
})

export type AssignmentRecord = z.infer<typeof assignmentRecord>
