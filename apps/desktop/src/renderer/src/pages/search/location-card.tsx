import type { Continent } from '@job-ai/core'
import { ALL_COUNTRY_CODES } from '@job-ai/core'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { Field, inputClass, selectClass } from '../../fields'
import type { Draft, LocationKind, UpdateDraft } from './types'

const CONTINENTS: { code: Continent; label: string }[] = [
  { code: 'AF', label: 'Africa' },
  { code: 'AN', label: 'Antarctica' },
  { code: 'AS', label: 'Asia' },
  { code: 'EU', label: 'Europe' },
  { code: 'NA', label: 'North America' },
  { code: 'OC', label: 'Oceania' },
  { code: 'SA', label: 'South America' }
]

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

function countryName(code: string): string {
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

export function LocationCard({ draft, onUpdate }: { draft: Draft; onUpdate: UpdateDraft }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Location</CardTitle>
        <CardDescription>
          You choose the search scope. It is never inferred from your resume.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Field label="Scope">
          <select
            className={selectClass}
            value={draft.locationKind}
            onChange={(event) => onUpdate('locationKind', event.target.value as LocationKind)}
          >
            <option value="remote_anywhere">Remote anywhere</option>
            <option value="country">One country</option>
            <option value="continent">One continent</option>
            <option value="city">One city</option>
            <option value="freeform">Freeform</option>
          </select>
        </Field>

        {draft.locationKind === 'country' ? (
          <Field label="Country">
            <select
              className={selectClass}
              value={draft.countryCode}
              onChange={(event) => onUpdate('countryCode', event.target.value)}
            >
              {ALL_COUNTRY_CODES.map((code) => (
                <option key={code} value={code}>
                  {countryName(code)} ({code})
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {draft.locationKind === 'continent' ? (
          <Field label="Continent">
            <select
              className={selectClass}
              value={draft.continent}
              onChange={(event) => onUpdate('continent', event.target.value as Continent)}
            >
              {CONTINENTS.map((continent) => (
                <option key={continent.code} value={continent.code}>
                  {continent.label}
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {draft.locationKind === 'city' ? (
          <>
            <Field label="City">
              <input
                className={inputClass}
                placeholder="Lisbon"
                value={draft.city}
                onChange={(event) => onUpdate('city', event.target.value)}
              />
            </Field>
            <Field label="Country" hint="Optional ISO alpha-2">
              <input
                className={cn(inputClass, 'uppercase')}
                maxLength={2}
                placeholder="PT"
                value={draft.cityCountry}
                onChange={(event) => onUpdate('cityCountry', event.target.value)}
              />
            </Field>
          </>
        ) : null}

        {draft.locationKind === 'freeform' ? (
          <Field label="Location text" hint="Applied in Phase 3">
            <input
              className={inputClass}
              placeholder="EMEA remote, GMT±3"
              value={draft.freeform}
              onChange={(event) => onUpdate('freeform', event.target.value)}
            />
          </Field>
        ) : null}
      </CardContent>
    </Card>
  )
}
