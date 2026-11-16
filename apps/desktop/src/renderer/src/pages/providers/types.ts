import type { IpcOutput } from '@job-ai/core'

export type Provider = IpcOutput<'providers:list'>['providers'][number]
export type Model = IpcOutput<'models:list'>['models'][number]
export type Assignment = IpcOutput<'assignments:list'>['assignments'][number]
export type Role = Assignment['role']

export function errorText(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause)
  return raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
}

export function money(value: number | null): string {
  return value === null ? '—' : `$${value.toFixed(2)}/M`
}

export function tokens(value: number | null): string {
  if (value === null) return '—'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1000) return `${Math.round(value / 1000)}k`
  return String(value)
}
