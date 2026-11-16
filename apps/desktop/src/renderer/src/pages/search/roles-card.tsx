import type { DatePosted, TitleMode } from '@job-ai/core'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { Field, inputClass, selectClass, textareaClass } from '../../fields'
import { titlesFrom } from './plan'
import type { Draft, UpdateDraft } from './types'

export function RolesCard({ draft, onUpdate }: { draft: Draft; onUpdate: UpdateDraft }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Roles</CardTitle>
        <CardDescription>
          One title per line. Matching is token-based, so “Backend Engineer” also finds “Senior
          Backend Engineer”.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Field label="Name">
          <input
            className={inputClass}
            placeholder="EU backend — remote"
            value={draft.name}
            onChange={(event) => onUpdate('name', event.target.value)}
          />
        </Field>
        <Field label="Job titles" hint={`${titlesFrom(draft.titlesText).length}/12`}>
          <textarea
            className={cn(textareaClass, 'min-h-[110px] resize-y font-mono text-xs')}
            placeholder={'Backend Engineer\nPlatform Engineer\nStaff Software Engineer'}
            value={draft.titlesText}
            onChange={(event) => onUpdate('titlesText', event.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Title match">
            <select
              className={selectClass}
              value={draft.titleMode}
              onChange={(event) => onUpdate('titleMode', event.target.value as TitleMode)}
            >
              <option value="any">Any title</option>
              <option value="all">All titles</option>
            </select>
          </Field>
          <Field label="Posted">
            <select
              className={selectClass}
              value={draft.datePosted}
              onChange={(event) => onUpdate('datePosted', event.target.value as DatePosted)}
            >
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="any">Any time</option>
            </select>
          </Field>
          <Field label="Per source" hint="1–1000">
            <input
              className={inputClass}
              type="number"
              min={1}
              max={1000}
              value={draft.maxPerSource}
              onChange={(event) => onUpdate('maxPerSource', event.target.value)}
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            className="size-3.5 accent-emerald-500"
            checked={draft.remoteOnly}
            onChange={(event) => onUpdate('remoteOnly', event.target.checked)}
          />
          Remote or unverified roles only
        </label>
      </CardContent>
    </Card>
  )
}
