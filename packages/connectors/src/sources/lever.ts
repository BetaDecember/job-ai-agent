import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import { HttpError } from '../http'
import {
  employmentFrom,
  locationsFrom,
  makePosting,
  malformedWarning,
  periodFrom,
  rawArray,
  rawRecord,
  salaryFromAmounts,
  str,
  strList,
  titleCaseSlug,
  workModeFrom
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

function postingsUrl(host: string, slug: string): string {
  return `https://${host}/v0/postings/${encodeURIComponent(slug)}?mode=json`
}

function fullDescription(record: Record<string, unknown>): string | null {
  const parts = [
    str(record.descriptionPlain) ?? stripHtml(str(record.description)),
    str(record.additionalPlain) ?? stripHtml(str(record.additional))
  ]

  for (const entry of rawArray(record.lists)) {
    const list = rawRecord(entry)
    if (!list) continue
    const label = str(list.text)
    const body = stripHtml(str(list.content))
    if (body) parts.push(label ? `${label}\n${body}` : body)
  }

  const joined = parts.filter((part): part is string => Boolean(part)).join('\n\n')
  return joined.length > 0 ? joined : null
}

export const leverMeta: ConnectorMeta = {
  id: 'lever',
  label: 'Lever',
  scope: 'board_slug',
  requiresKey: false,
  requiresSlug: true
}

export function leverSource(deps: SourceDeps): JobSource {
  return {
    meta: leverMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      if (!target.slug) {
        return { postings: [], warnings: ['Lever needs a board slug.'] }
      }

      const call = fetchContext(context)
      let payload: unknown

      try {
        payload = await deps.client.getJson(postingsUrl('api.lever.co', target.slug), call)
      } catch (cause) {
        // Lever runs a separate EU tenant; a board only exists on one of them.
        if (!(cause instanceof HttpError) || cause.status !== 404) throw cause
        payload = await deps.client.getJson(postingsUrl('api.eu.lever.co', target.slug), call)
      }

      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      for (const entry of rawArray(payload)) {
        const record = rawRecord(entry)
        if (!record) continue

        const title = str(record.text)
        const url = str(record.hostedUrl)
        const id = str(record.id)
        if (!title || !url || !id) {
          skipped += 1
          continue
        }

        const categories = rawRecord(record.categories) ?? {}
        const allLocations = strList(categories.allLocations)
        const location = allLocations.length > 0 ? allLocations : [str(categories.location)]
        const salaryRange = rawRecord(record.salaryRange)

        postings.push(
          makePosting({
            source: 'lever',
            sourceJobId: id,
            title,
            company: titleCaseSlug(target.slug),
            companySlug: target.slug,
            url,
            applyUrl: str(record.applyUrl),
            descriptionText: fullDescription(record),
            employmentType: employmentFrom(categories.commitment),
            salary: salaryFromAmounts(
              typeof salaryRange?.min === 'number' ? salaryRange.min : null,
              typeof salaryRange?.max === 'number' ? salaryRange.max : null,
              str(salaryRange?.currency),
              periodFrom(salaryRange?.interval)
            ),
            postedAt: toIso(record.createdAt),
            fetchedAt,
            locations: locationsFrom(location, { workMode: workModeFrom(record.workplaceType) })
          })
        )

        if (postings.length >= target.limit) break
      }

      return { postings, warnings: malformedWarning(skipped) }
    },

    async enrich(posting: JobPosting): Promise<JobPosting> {
      return posting
    }
  }
}
