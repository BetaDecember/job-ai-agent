import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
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
  strList
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

const ENDPOINT = 'https://himalayas.app/jobs/api'

export const himalayasMeta: ConnectorMeta = {
  id: 'himalayas',
  label: 'Himalayas',
  scope: 'global',
  requiresKey: false,
  requiresSlug: false
}

export function himalayasSource(deps: SourceDeps): JobSource {
  return {
    meta: himalayasMeta,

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
        const url = str(record.guid) ?? str(record.applicationLink)
        if (!title || !url) {
          skipped += 1
          continue
        }

        const restrictions = strList(record.locationRestrictions)

        postings.push(
          makePosting({
            source: 'himalayas',
            sourceJobId: str(record.guid) ?? url,
            title,
            company: str(record.companyName),
            companySlug: str(record.companySlug) ?? str(record.companyName),
            url,
            applyUrl: str(record.applicationLink),
            descriptionText: stripHtml(str(record.description)),
            employmentType: employmentFrom(record.employmentType),
            salary: salaryFromAmounts(
              typeof record.minSalary === 'number' ? record.minSalary : null,
              typeof record.maxSalary === 'number' ? record.maxSalary : null,
              str(record.currency)?.toUpperCase() ?? null,
              periodFrom(record.salaryPeriod)
            ),
            postedAt: toIso(record.pubDate),
            fetchedAt,
            locations: locationsFrom(restrictions.length > 0 ? restrictions : ['Remote'], {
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
