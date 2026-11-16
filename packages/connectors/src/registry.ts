import type { SourceId } from '@job-ai/core'
import type { HttpClient } from './http'
import { adzunaMeta, adzunaSource } from './sources/adzuna'
import { arbeitnowMeta, arbeitnowSource } from './sources/arbeitnow'
import { ashbyMeta, ashbySource } from './sources/ashby'
import { greenhouseMeta, greenhouseSource } from './sources/greenhouse'
import { himalayasMeta, himalayasSource } from './sources/himalayas'
import { leverMeta, leverSource } from './sources/lever'
import { remoteOkMeta, remoteOkSource } from './sources/remoteok'
import { remotiveMeta, remotiveSource } from './sources/remotive'
import { workableMeta, workableSource } from './sources/workable'
import type { ConnectorMeta, JobSource } from './types'

export interface AdzunaCredentials {
  appId: string
  appKey: string
}

export interface CreateSourcesOptions {
  client: HttpClient
  now?: () => string
  adzuna?: AdzunaCredentials
}

export const CONNECTOR_REGISTRY: readonly ConnectorMeta[] = [
  greenhouseMeta,
  leverMeta,
  ashbyMeta,
  workableMeta,
  remoteOkMeta,
  remotiveMeta,
  arbeitnowMeta,
  himalayasMeta,
  adzunaMeta
]

export function connectorMeta(id: SourceId): ConnectorMeta | undefined {
  return CONNECTOR_REGISTRY.find((meta) => meta.id === id)
}

/**
 * Builds one source. Adzuna returns null without credentials so the caller can
 * report "not configured" instead of pretending the source will work.
 */
export function createSource(id: SourceId, options: CreateSourcesOptions): JobSource | null {
  const deps = { client: options.client, now: options.now }

  switch (id) {
    case 'greenhouse':
      return greenhouseSource(deps)
    case 'lever':
      return leverSource(deps)
    case 'ashby':
      return ashbySource(deps)
    case 'workable':
      return workableSource(deps)
    case 'remoteok':
      return remoteOkSource(deps)
    case 'remotive':
      return remotiveSource(deps)
    case 'arbeitnow':
      return arbeitnowSource(deps)
    case 'himalayas':
      return himalayasSource(deps)
    case 'adzuna':
      return options.adzuna
        ? adzunaSource({ ...deps, appId: options.adzuna.appId, appKey: options.adzuna.appKey })
        : null
  }
}

export function createSources(
  ids: readonly SourceId[],
  options: CreateSourcesOptions
): JobSource[] {
  const sources: JobSource[] = []
  for (const id of new Set(ids)) {
    const source = createSource(id, options)
    if (source) sources.push(source)
  }
  return sources
}
