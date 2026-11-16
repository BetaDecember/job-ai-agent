import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

export interface AgentRunStart {
  agent: string
  jobId?: string | null
  input?: unknown
}

export interface AgentRunFinish {
  id: string
  status: 'ok' | 'partial' | 'failed'
  output?: unknown
  error?: string | null
}

export function startAgentRun(db: Database.Database, input: AgentRunStart, now: string): string {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO agent_runs (id, agent, job_id, status, input, started_at)
     VALUES (?, ?, ?, 'running', ?, ?)`
  ).run(id, input.agent, input.jobId ?? null, JSON.stringify(input.input ?? {}), now)
  return id
}

export function finishAgentRun(db: Database.Database, input: AgentRunFinish, now: string): void {
  db.prepare(
    `UPDATE agent_runs
        SET status = ?, output = ?, error = ?, finished_at = ?
      WHERE id = ?`
  ).run(
    input.status,
    input.output === undefined ? null : JSON.stringify(input.output),
    input.error ?? null,
    now,
    input.id
  )
}

export interface LlmCallWrite {
  agentRunId: string | null
  provider: string
  model: string
  promptTokens: number
  completionTokens: number
  costUsd: number
  latencyMs: number
  status: 'ok' | 'error'
}

export function recordLlmCall(db: Database.Database, input: LlmCallWrite, now: string): string {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO llm_calls
       (id, agent_run_id, provider, model, prompt_tokens, completion_tokens, cost_usd,
        latency_ms, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.agentRunId,
    input.provider,
    input.model,
    Math.max(0, Math.round(input.promptTokens)),
    Math.max(0, Math.round(input.completionTokens)),
    Math.max(0, input.costUsd),
    Math.max(0, Math.round(input.latencyMs)),
    input.status,
    now
  )
  return id
}
