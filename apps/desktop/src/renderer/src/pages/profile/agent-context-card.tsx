import type { Profile } from '@job-ai/core'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@job-ai/ui'
import type { VariantSummary } from './types'

export function AgentContextCard({
  profile,
  variants
}: {
  profile: Profile
  variants: VariantSummary[]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>What agents see</CardTitle>
        <CardDescription>
          Grounded context assembled from this profile and the default resume.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-[11px] text-zinc-400 sm:grid-cols-2">
        <div>
          <span className="text-zinc-600">Name:</span> {profile.fullName ?? '—'}
        </div>
        <div>
          <span className="text-zinc-600">Headline:</span> {profile.headline ?? '—'}
        </div>
        <div>
          <span className="text-zinc-600">Location:</span>{' '}
          {[profile.city, profile.countryCode].filter(Boolean).join(', ') || '—'}
        </div>
        <div>
          <span className="text-zinc-600">Remote only:</span>{' '}
          {profile.workPreferences.remoteOnly ? 'yes' : 'no'}
        </div>
        <div>
          <span className="text-zinc-600">Seniority:</span> {profile.workPreferences.seniority}
        </div>
        <div>
          <span className="text-zinc-600">Must-have skills:</span>{' '}
          {profile.workPreferences.mustHaveSkills.join(', ') || '—'}
        </div>
        <div>
          <span className="text-zinc-600">Default resume:</span>{' '}
          {variants.find((variant) => variant.isDefault)?.name ?? 'none'}
        </div>
      </CardContent>
    </Card>
  )
}
