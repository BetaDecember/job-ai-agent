import type { AgentRole } from '@job-ai/llm'

export interface AgentDefinition {
  role: AgentRole
  label: string
  purpose: string
  /** Which model slot the orchestrator reads. Models are user-assigned, never hardcoded. */
  modelSlot: AgentRole
}

export const AGENTS: readonly AgentDefinition[] = [
  {
    role: 'scout',
    label: 'Scout',
    purpose: 'Turns a search plan into concrete queries and gathers postings.',
    modelSlot: 'scout'
  },
  {
    role: 'analyst',
    label: 'Analyst',
    purpose: 'Scores a posting against the profile and explains the score.',
    modelSlot: 'analyst'
  },
  {
    role: 'tailor',
    label: 'Tailor',
    purpose: 'Proposes grounded edits to resume blocks for one posting.',
    modelSlot: 'tailor'
  },
  {
    role: 'writer',
    label: 'Writer',
    purpose: 'Drafts a cover letter whose every claim traces to the profile.',
    modelSlot: 'writer'
  },
  {
    role: 'copilot',
    label: 'Copilot',
    purpose: 'Maps application form fields to profile values for user approval.',
    modelSlot: 'copilot'
  }
]

export * from './discovery/pipeline'
export * from './applications/classify'
export * from './applications/copilot'
export * from './applications/local'
export * from './applications/pipeline'
export * from './applications/resolve'
export * from './applications/sources'
export * from './applications/types'
export * from './screening/analyst'
export * from './screening/pipeline'
export * from './tailoring/pipeline'
export * from './tailoring/tailor'
export * from './tailoring/writer'
