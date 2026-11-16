import type { JobPosting } from '@job-ai/core'
import { fetchContext, nowOf, type SourceDeps } from '../deps'
import {
  employmentFrom,
  locationsFrom,
  makePosting,
  malformedWarning,
  rawArray,
  rawRecord,
  salaryFromAmounts,
  str
} from '../parse'
import { stripHtml, toIso } from '../text'
import type { ConnectorMeta, FetchContext, FetchResult, JobSource } from '../types'

const PAGE_SIZE = 50
const MAX_PAGES = 10

const CURRENCY_BY_COUNTRY: Readonly<Record<string, string>> = {
  AT: 'EUR',
  AU: 'AUD',
  BE: 'EUR',
  BR: 'BRL',
  CA: 'CAD',
  CH: 'CHF',
  DE: 'EUR',
  ES: 'EUR',
  FR: 'EUR',
  GB: 'GBP',
  IN: 'INR',
  IT: 'EUR',
  MX: 'MXN',
  NL: 'EUR',
  NZ: 'NZD',
  PL: 'PLN',
  SG: 'SGD',
  US: 'USD',
  ZA: 'ZAR'
}

export interface AdzunaDeps extends SourceDeps {
  appId: string
  appKey: string
}

export const adzunaMeta: ConnectorMeta = {
  id: 'adzuna',
  label: 'Adzuna',
  scope: 'country_scoped',
  requiresKey: true,
  requiresSlug: false,
  attribution: 'Jobs via Adzuna'
}

function searchUrl(deps: AdzunaDeps, country: string, page: number, query: string): string {
  const params = new URLSearchParams({
    app_id: deps.appId,
    app_key: deps.appKey,
    results_per_page: String(PAGE_SIZE),
    what: query,
    sort_by: 'date',
    'content-type': 'application/json'
  })
  return `https://api.adzuna.com/v1/api/jobs/${country.toLowerCase()}/search/${page}?${params.toString()}`
}

export function adzunaSource(deps: AdzunaDeps): JobSource {
  return {
    meta: adzunaMeta,

    async fetchIndex(target, context: FetchContext): Promise<FetchResult> {
      if (!target.countryCode) {
        return { postings: [], warnings: ['Adzuna needs a country code.'] }
      }

      const country = target.countryCode.toUpperCase()
      const query = target.query ?? target.titles.join(' ')
      const pages = Math.min(Math.max(1, Math.ceil(target.limit / PAGE_SIZE)), MAX_PAGES)
      const fetchedAt = nowOf(context, deps)
      const postings: JobPosting[] = []
      const warnings: string[] = []
      let skipped = 0

      for (let page = 1; page <= pages && postings.length < target.limit; page += 1) {
        let payload: unknown

        try {
          payload = await deps.client.getJson(
            searchUrl(deps, country, page, query),
            fetchContext(context)
          )
        } catch (cause) {
          if (page === 1) throw cause
          warnings.push(
            `Adzuna ${country} page ${page} failed: ${cause instanceof Error ? cause.message : String(cause)}`
          )
          break
        }

        const results = rawArray(rawRecord(payload)?.results)
        if (results.length === 0) break

        for (const entry of results) {
          const record = rawRecord(entry)
          if (!record) continue

          const title = str(record.title)
          const url = str(record.redirect_url)
          if (!title || !url) {
            skipped += 1
            continue
          }

          const company = rawRecord(record.company)
          const place = rawRecord(record.location)
          const area = rawArray(place?.area)
            .map((part) => str(part))
            .filter((part): part is string => part !== null)
          const rawLocation = str(place?.display_name) ?? (area.length > 0 ? area.join(', ') : null)

          postings.push(
            makePosting({
              source: 'adzuna',
              sourceJobId: str(record.id) ?? url,
              title,
              company: str(company?.display_name),
              url,
              descriptionText: stripHtml(str(record.description)),
              employmentType: employmentFrom(
                `${str(record.contract_time) ?? ''} ${str(record.contract_type) ?? ''}`
              ),
              salary: salaryFromAmounts(
                typeof record.salary_min === 'number' ? record.salary_min : null,
                typeof record.salary_max === 'number' ? record.salary_max : null,
                CURRENCY_BY_COUNTRY[country] ?? null,
                'year'
              ),
              postedAt: toIso(record.created),
              fetchedAt,
              locations: locationsFrom([rawLocation])
            })
          )

          if (postings.length >= target.limit) break
        }
      }

      return { postings, warnings: [...malformedWarning(skipped), ...warnings] }
    },

    // Adzuna returns a snippet only, so the redirect page supplies the body.
    async enrich(posting: JobPosting, context: FetchContext): Promise<JobPosting> {
      const html = await deps.client.getText(posting.url, fetchContext(context))
      return {
        ...posting,
        descriptionText: stripHtml(html) ?? posting.descriptionText,
        enrichedAt: nowOf(context, deps)
      }
    }
  }
}
