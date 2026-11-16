import type { SourceId } from '@job-ai/core'

export interface SourceHealthRecord {
  id: SourceId
  state: 'ok' | 'degraded'
  lastError: string | null
  changedAt: string | null
}

/**
 * Per-source health. A failing source goes degraded and the run continues;
 * the pipeline records every transition here so the UI can explain itself.
 */
export class ConnectorHealth {
  private readonly records = new Map<SourceId, SourceHealthRecord>()

  markOk(id: SourceId, now: string): void {
    const previous = this.records.get(id)
    if (previous?.state === 'ok') {
      previous.lastError = null
      return
    }
    this.records.set(id, { id, state: 'ok', lastError: null, changedAt: now })
  }

  markDegraded(id: SourceId, error: string, now: string): void {
    const previous = this.records.get(id)
    if (previous?.state === 'degraded' && previous.lastError === error) return
    this.records.set(id, { id, state: 'degraded', lastError: error, changedAt: now })
  }

  get(id: SourceId): SourceHealthRecord | undefined {
    return this.records.get(id)
  }

  list(): SourceHealthRecord[] {
    return [...this.records.values()]
  }
}
