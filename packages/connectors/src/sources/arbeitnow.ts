import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import {
  employmentFrom,
  locationsFrom,
  makePosting,
  malformedWarning,
  rawArray,
  rawRecord,
  str,
  strList
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

const ENDPOINT = 'https://arbeitnow.com/api/job-board-api'

export const arbeitnowMeta: ConnectorMeta = {
  id: 'arbeitnow',
  label: 'Arbeitnow',
  scope: 'global',
  requiresKey: false,
  requiresSlug: false
}

export function arbeitnowSource(deps: SourceDeps): JobSource {
  return {
    meta: arbeitnowMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      const payload = await deps.client.getJson(ENDPOINT, fetchContext(context))
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      const jobs = rawRecord(payload)?.data
      for (const entry of rawArray(jobs)) {
        const record = rawRecord(entry)
        if (!record) continue

        const title = str(record.title)
        const url = str(record.url)
        if (!title || !url) {
          skipped += 1
          continue
        }

        const remote = record.remote === true
        const jobTypes = strList(record.job_types)

        postings.push(
          makePosting({
            source: 'arbeitnow',
            sourceJobId: str(record.slug) ?? url,
            title,
            company: str(record.company_name),
            companySlug: str(record.company_name),
            url,
            descriptionText: stripHtml(str(record.description)),
            employmentType: employmentFrom(jobTypes.join(' ')),
            postedAt: toIso(record.created_at),
            fetchedAt,
            locations: locationsFrom([str(record.location) ?? 'Remote'], {
              workMode: remote ? 'remote' : undefined
            })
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
