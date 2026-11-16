import type {
  ApplicationFieldState,
  ApplicationSessionStatus,
  ApplicationStatus
} from '@job-ai/core'

export type Tone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info'

export const SESSION_STATUS_LABEL: Record<ApplicationSessionStatus, string> = {
  open: 'Open',
  mapped: 'Mapped',
  filling: 'Filling',
  filled: 'Filled',
  closed: 'Closed',
  failed: 'Failed'
}

export const SESSION_STATUS_TONE: Record<ApplicationSessionStatus, Tone> = {
  open: 'info',
  mapped: 'warning',
  filling: 'info',
  filled: 'positive',
  closed: 'neutral',
  failed: 'danger'
}

export const FIELD_STATE_LABEL: Record<ApplicationFieldState, string> = {
  proposed: 'Proposed',
  approved: 'Approved',
  rejected: 'Rejected',
  filled: 'Filled',
  failed: 'Failed',
  blocked: 'Blocked',
  manual: 'Manual'
}

export const FIELD_STATE_TONE: Record<ApplicationFieldState, Tone> = {
  proposed: 'warning',
  approved: 'info',
  rejected: 'neutral',
  filled: 'positive',
  failed: 'danger',
  blocked: 'danger',
  manual: 'neutral'
}

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  prepared: 'Prepared',
  applied: 'Applied',
  interviewing: 'Interviewing',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn'
}

export const APPLICATION_STATUS_TONE: Record<ApplicationStatus, Tone> = {
  prepared: 'neutral',
  applied: 'positive',
  interviewing: 'info',
  offer: 'positive',
  rejected: 'danger',
  withdrawn: 'neutral'
}

export function errorText(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function statusTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}
