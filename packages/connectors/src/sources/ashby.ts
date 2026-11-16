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
  str,
  titleCaseSlug,
  workModeFrom
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

function boardUrl(slug: string): string {
  return `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`
}

function secondaryLocations(record: Record<string, unknown>): string[] {
  const result: string[] = []
  for (const entry of rawArray(record.secondaryLocations)) {
    if (typeof entry === 'string') {
      const text = str(entry)
      if (text) result.push(text)
      continue
    }
    const location = str(rawRecord(entry)?.location)
    if (location) result.push(location)
  }
  return result
}

export const ashbyMeta: ConnectorMeta = {
  id: 'ashby',
  label: 'Ashby',
  scope: 'board_slug',
  requiresKey: false,
  requiresSlug: true
}

export function ashbySource(deps: SourceDeps): JobSource {
  return {
    meta: ashbyMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      if (!target.slug) {
        return { postings: [], warnings: ['Ashby needs a board slug.'] }
      }

      const payload = await deps.client.getJson(boardUrl(target.slug), fetchContext(context))
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      const jobs = rawRecord(payload)?.jobs
      for (const entry of rawArray(jobs)) {
        const record = rawRecord(entry)
        if (!record) continue
        if (record.isListed === false) continue

        const title = str(record.title)
        const url = str(record.jobUrl)
        const id = str(record.id)
        if (!title || !url || !id) {
          skipped += 1
          continue
        }

        const workplace = workModeFrom(record.workplaceType)
        const locations = [str(record.location), ...secondaryLocations(record)]
        const compensation = rawRecord(record.compensation)

        postings.push(
          makePosting({
            source: 'ashby',
            sourceJobId: id,
            title,
            company: str(record.companyName) ?? titleCaseSlug(target.slug),
            companySlug: target.slug,
            url,
            applyUrl: str(record.applyUrl),
            descriptionText: str(record.descriptionPlain) ?? stripHtml(str(record.descriptionHtml)),
            employmentType: employmentFrom(record.employmentType),
            salary: salaryFromText(
              compensation?.compensationTierSummary ??
                compensation?.summary ??
                record.compensationTierSummary
            ),
            postedAt: toIso(record.publishedAt),
            fetchedAt,
            locations: locationsFrom(locations, {
              workMode: workplace ?? (record.isRemote === true ? 'remote' : undefined)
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
