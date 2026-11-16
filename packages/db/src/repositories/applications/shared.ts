import { applicationMapReport, type ApplicationMapReport } from '@job-ai/core'

export const EMPTY_APPLICATION_MAP_REPORT: ApplicationMapReport = {
  model: null,
  path: null,
  local: 0,
  copilot: 0,
  blocked: 0,
  manual: 0,
  warnings: [],
  promptTokens: 0,
  completionTokens: 0
}

export function jsonObject(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

export function reportFrom(value: string): ApplicationMapReport {
  const parsed = applicationMapReport.safeParse(jsonObject(value))
  return parsed.success ? parsed.data : EMPTY_APPLICATION_MAP_REPORT
}
