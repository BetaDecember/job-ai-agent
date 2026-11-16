import { z } from 'zod'
import { locationScope } from './location'

export const sourceId = z.enum([
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'remoteok',
  'remotive',
  'arbeitnow',
  'himalayas',
  'adzuna'
])
export type SourceId = z.infer<typeof sourceId>

export const titleMode = z.enum(['any', 'all'])
export type TitleMode = z.infer<typeof titleMode>

/** Local settings key for board-scoped source configuration. */
export const CONNECTOR_BOARDS_SETTING = 'connectors.boards'

export const datePosted = z.enum(['24h', '7d', '30d', 'any'])
export type DatePosted = z.infer<typeof datePosted>

/**
 * A user's intent, compiled into queries by the plan compiler.
 *
 * `titles` is always user-supplied. There are no seeded titles: the "Global
 * Remote" preset is generated from what the user entered.
 */
export const searchPlan = z
  .object({
    titles: z.array(z.string().trim().min(1)).min(1).max(12),
    titleMode: titleMode.default('any'),
    location: locationScope,
    datePosted: datePosted.default('30d'),
    sources: z.array(sourceId).min(1),
    maxPerSource: z.number().int().min(1).max(1000).default(200),
    remoteOnly: z.boolean().default(true)
  })
  .strict()
export type SearchPlan = z.infer<typeof searchPlan>

/** One concrete request the pipeline will make. */
export interface QueryTarget {
  source: SourceId
  /** Connector slug where the source needs one (a board name or an employer). */
  slug?: string
  titles: string[]
  titleMode: TitleMode
  countryCode?: string
  limit: number
  query?: string
}

export interface PlanEstimate {
  targets: number
  sources: number
  /** Upper bound on index-phase postings, before filtering. */
  maxPostings: number
  /** True when the plan fans out across countries and should be confirmed first. */
  needsConfirmation: boolean
  notes: string[]
}
