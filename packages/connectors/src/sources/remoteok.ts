import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import {
  employmentFrom,
  makePosting,
  malformedWarning,
  locationsFrom,
  rawArray,
  rawRecord,
  salaryFromAmounts,
  str,
  strList
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

const ENDPOINT = 'https://remoteok.com/api'

export const remoteOkMeta: ConnectorMeta = {
  id: 'remoteok',
  label: 'Remote OK',
  scope: 'global',
  requiresKey: false,
  requiresSlug: false,
  attribution: 'Jobs via Remote OK'
}

export function remoteOkSource(deps: SourceDeps): JobSource {
  return {
    meta: remoteOkMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      const payload = await deps.client.getJson(ENDPOINT, fetchContext(context))
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      for (const entry of rawArray(payload)) {
        const record = rawRecord(entry)
        if (!record) continue
        // Remote OK puts its API terms at index 0, not a posting.
        if (record.legal) continue

        const title = str(record.position)
        const url = str(record.url) ?? str(record.apply_url)
        if (!title || !url) {
          skipped += 1
          continue
        }

        const tags = strList(record.tags)
        const salary = salaryFromAmounts(
          typeof record.salary_min === 'number' ? record.salary_min : null,
          typeof record.salary_max === 'number' ? record.salary_max : null,
          'USD',
          'year'
        )

        postings.push(
          makePosting({
            source: 'remoteok',
            sourceJobId: str(record.id) ?? str(record.slug) ?? url,
            title,
            company: str(record.company),
            companySlug: str(record.company),
            url,
            applyUrl: str(record.apply_url),
            descriptionText: stripHtml(str(record.description)),
            employmentType: employmentFrom(tags.join(' ')),
            salary,
            postedAt: toIso(record.date ?? record.epoch),
            fetchedAt,
            locations: locationsFrom([str(record.location) ?? 'Remote'], { workMode: 'remote' })
          })
        )

        if (postings.length >= target.limit) break
      }

      return { postings, warnings: malformedWarning(skipped) }
    },

    // Remote OK ships the full description in the feed.
    async enrich(posting: JobPosting): Promise<JobPosting> {
      return posting
    }
  }
}
