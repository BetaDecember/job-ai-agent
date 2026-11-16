import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { Field, inputClass, selectClass, textareaClass } from '../../fields'
import type { FormState, Seniority, UpdateForm } from './types'

const SENIORITY: Seniority[] = [
  'any',
  'intern',
  'junior',
  'mid',
  'senior',
  'staff',
  'principal',
  'director'
]

export function IdentityCard({ form, onUpdate }: { form: FormState; onUpdate: UpdateForm }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Identity</CardTitle>
        <CardDescription>Contact details and positioning.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name">
            <input
              className={inputClass}
              value={form.fullName}
              onChange={(event) => onUpdate('fullName', event.target.value)}
            />
          </Field>
          <Field label="Headline">
            <input
              className={inputClass}
              placeholder="Senior backend engineer"
              value={form.headline}
              onChange={(event) => onUpdate('headline', event.target.value)}
            />
          </Field>
          <Field label="Email">
            <input
              className={inputClass}
              value={form.email}
              onChange={(event) => onUpdate('email', event.target.value)}
            />
          </Field>
          <Field label="Phone">
            <input
              className={inputClass}
              value={form.phone}
              onChange={(event) => onUpdate('phone', event.target.value)}
            />
          </Field>
          <Field label="City">
            <input
              className={inputClass}
              value={form.city}
              onChange={(event) => onUpdate('city', event.target.value)}
            />
          </Field>
          <Field label="Country" hint="ISO 3166-1 alpha-2, e.g. PT">
            <input
              className={cn(inputClass, 'uppercase')}
              maxLength={2}
              value={form.countryCode}
              onChange={(event) => onUpdate('countryCode', event.target.value)}
            />
          </Field>
        </div>

        <Field label="Summary">
          <textarea
            className={cn(textareaClass, 'min-h-[96px] resize-y')}
            value={form.summary}
            onChange={(event) => onUpdate('summary', event.target.value)}
          />
        </Field>

        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-medium text-zinc-400">Links</span>
          {form.links.length === 0 ? (
            <p className="text-[11px] text-zinc-600">No links yet.</p>
          ) : null}
          {form.links.map((link, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                className={cn(inputClass, 'w-28 shrink-0')}
                placeholder="Label"
                value={link.label}
                onChange={(event) =>
                  onUpdate(
                    'links',
                    form.links.map((entry, entryIndex) =>
                      entryIndex === index ? { ...entry, label: event.target.value } : entry
                    )
                  )
                }
              />
              <input
                className={inputClass}
                placeholder="https://…"
                value={link.url}
                onChange={(event) =>
                  onUpdate(
                    'links',
                    form.links.map((entry, entryIndex) =>
                      entryIndex === index ? { ...entry, url: event.target.value } : entry
                    )
                  )
                }
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onUpdate(
                    'links',
                    form.links.filter((_, entryIndex) => entryIndex !== index)
                  )
                }
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => onUpdate('links', [...form.links, { label: '', url: '' }])}
          >
            Add link
          </Button>
        </div>

        <div className="grid gap-3 border-t border-zinc-900 pt-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              className="size-3.5 accent-emerald-500"
              checked={form.remoteOnly}
              onChange={(event) => onUpdate('remoteOnly', event.target.checked)}
            />
            Remote roles only
          </label>
          <Field label="Timezone">
            <input
              className={inputClass}
              placeholder="Europe/Lisbon"
              value={form.timezone}
              onChange={(event) => onUpdate('timezone', event.target.value)}
            />
          </Field>
          <Field label="Seniority">
            <select
              className={selectClass}
              value={form.seniority}
              onChange={(event) => onUpdate('seniority', event.target.value as Seniority)}
            >
              {SENIORITY.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Must-have skills"
            hint="Comma separated. Screenings reject postings that mention none of these."
          >
            <input
              className={inputClass}
              placeholder="TypeScript, PostgreSQL, Kubernetes"
              value={form.mustHaveSkills}
              onChange={(event) => onUpdate('mustHaveSkills', event.target.value)}
            />
          </Field>
        </div>
      </CardContent>
    </Card>
  )
}
