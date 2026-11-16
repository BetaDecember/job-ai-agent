import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import { locationsFrom, makePosting, malformedWarning, rawArray, rawRecord, str } from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

function boardUrl(slug: string): string {
  return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=false`
}

function detailUrl(slug: string, jobId: string): string {
  return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(jobId)}?questions=false`
}

export const greenhouseMeta: ConnectorMeta = {
  id: 'greenhouse',
  label: 'Greenhouse',
  scope: 'board_slug',
  requiresKey: false,
  requiresSlug: true
}

export function greenhouseSource(deps: SourceDeps): JobSource {
  return {
    meta: greenhouseMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      if (!target.slug) {
        return { postings: [], warnings: ['Greenhouse needs a board slug.'] }
      }

      const payload = await deps.client.getJson(boardUrl(target.slug), fetchContext(context))
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      const jobs = rawRecord(payload)?.jobs
      for (const entry of rawArray(jobs)) {
        const record = rawRecord(entry)
        if (!record) continue

        const title = str(record.title)
        const url = str(record.absolute_url)
        const id = str(record.id)
        if (!title || !url || !id) {
          skipped += 1
          continue
        }

        const location = rawRecord(record.location)

        postings.push(
          makePosting({
            source: 'greenhouse',
            sourceJobId: id,
            title,
            company: str(record.company_name) ?? target.slug,
            companySlug: target.slug,
            url,
            descriptionText: null,
            postedAt: toIso(record.first_published ?? record.updated_at),
            fetchedAt,
            locations: locationsFrom([str(location?.name)])
          })
        )

        if (postings.length >= target.limit) break
      }

      return { postings, warnings: malformedWarning(skipped) }
    },

    // Greenhouse's index omits the body; one detail request fills it in.
    async enrich(posting: JobPosting, context: FetchContext): Promise<JobPosting> {
      const slug = posting.companySlug
      if (!slug) return posting

      const payload = await deps.client.getJson(
        detailUrl(slug, posting.sourceJobId),
        fetchContext(context)
      )
      const record = rawRecord(payload)

      return {
        ...posting,
        descriptionText: stripHtml(str(record?.content)) ?? posting.descriptionText,
        enrichedAt: nowOf(context, deps)
      }
    }
  }
}
