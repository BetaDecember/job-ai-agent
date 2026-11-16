import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import {
  employmentFrom,
  locationParts,
  locationsFrom,
  makePosting,
  malformedWarning,
  num,
  rawArray,
  rawRecord,
  salaryFromAmounts,
  str,
  titleCaseSlug
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

function widgetUrl(slug: string): string {
  return `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`
}

function fullDescription(record: Record<string, unknown>): string | null {
  const parts = [record.description, record.requirements, record.benefits]
    .map((part) => stripHtml(str(part)))
    .filter((part): part is string => Boolean(part))
  const joined = parts.join('\n\n')
  return joined.length > 0 ? joined : null
}

export const workableMeta: ConnectorMeta = {
  id: 'workable',
  label: 'Workable',
  scope: 'board_slug',
  requiresKey: false,
  requiresSlug: true
}

export function workableSource(deps: SourceDeps): JobSource {
  return {
    meta: workableMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      if (!target.slug) {
        return { postings: [], warnings: ['Workable needs a board slug.'] }
      }

      const payload = await deps.client.getJson(widgetUrl(target.slug), fetchContext(context))
      const board = rawRecord(payload)
      const jobs = rawArray(board?.jobs)
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      let skipped = 0

      for (const entry of jobs) {
        const record = rawRecord(entry)
        if (!record) continue

        const title = str(record.title)
        const url = str(record.url) ?? str(record.shortlink) ?? str(record.application_url)
        if (!title || !url) {
          skipped += 1
          continue
        }

        const place = rawRecord(record.location)
        const rawLocation = locationParts(str(place?.city), str(place?.region), str(place?.country))

        postings.push(
          makePosting({
            source: 'workable',
            sourceJobId: str(record.id) ?? str(record.shortcode) ?? url,
            title,
            company: str(record.company_name) ?? str(board?.name) ?? titleCaseSlug(target.slug),
            companySlug: target.slug,
            url,
            applyUrl: str(record.application_url),
            descriptionText: fullDescription(record),
            employmentType: employmentFrom(record.employment_type),
            salary: salaryFromAmounts(
              num(record.salary_from),
              num(record.salary_to),
              str(record.salary_currency)?.toUpperCase() ?? null,
              'year'
            ),
            postedAt: toIso(record.created_at),
            fetchedAt,
            locations: locationsFrom([rawLocation], {
              workMode: record.telecommuting === true ? 'remote' : undefined
            })
          })
        )

        if (postings.length >= target.limit) break
      }

      const warnings = malformedWarning(skipped)
      if (jobs.length === 0) {
        warnings.push(
          `Workable board ${target.slug} returned no jobs; the widget may be empty or disabled.`
        )
      }

      return { postings, warnings }
    },

    async enrich(posting: JobPosting): Promise<JobPosting> {
      return posting
    }
  }
}
