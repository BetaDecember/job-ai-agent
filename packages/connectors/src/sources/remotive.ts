import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import {
  employmentFrom,
  locationsFrom,
  makePosting,
  malformedWarning,
  rawArray,
  rawRecord,
  salaryFromText,
  str
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

const ENDPOINT = 'https://remotive.com/api/remote-jobs'

export const remotiveMeta: ConnectorMeta = {
  id: 'remotive',
  label: 'Remotive',
  scope: 'global',
  requiresKey: false,
  requiresSlug: false,
  attribution: 'Jobs via Remotive'
}

export function remotiveSource(deps: SourceDeps): JobSource {
  return {
    meta: remotiveMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      const payload = await deps.client.getJson(ENDPOINT, fetchContext(context))
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      const jobs = rawRecord(payload)?.jobs
      for (const entry of rawArray(jobs)) {
        const record = rawRecord(entry)
        if (!record) continue

        const title = str(record.title)
        const url = str(record.url)
        if (!title || !url) {
          skipped += 1
          continue
        }

        postings.push(
          makePosting({
            source: 'remotive',
            sourceJobId: str(record.id) ?? url,
            title,
            company: str(record.company_name),
            companySlug: str(record.company_name),
            url,
            descriptionText: stripHtml(str(record.description)),
            employmentType: employmentFrom(record.job_type),
            salary: salaryFromText(record.salary),
            postedAt: toIso(record.publication_date),
            fetchedAt,
            locations: locationsFrom([str(record.candidate_required_location) ?? 'Remote'], {
              workMode: 'remote'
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
