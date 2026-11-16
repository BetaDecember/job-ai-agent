import { agentRoleLabel, type AgentRole } from '@job-ai/core'
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@job-ai/ui'
import { selectClass } from '../../fields'
import type { Assignment, Model, Provider, Role } from './types'

const ROLES = Object.keys(agentRoleLabel) as AgentRole[]

export function RoleBindings({
  assignments,
  providers,
  byProvider,
  models,
  busy,
  onBind
}: {
  assignments: Assignment[]
  providers: Provider[]
  byProvider: Map<string, Model[]>
  models: Model[]
  busy: string | null
  onBind: (role: Role, raw: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agent roles</CardTitle>
        <CardDescription>
          One model per role. Probed capability decides how output is requested.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-zinc-800/60">
          {ROLES.map((role) => {
            const assignment = assignments.find((item) => item.role === role)
            const bound =
              assignment === undefined
                ? null
                : (models.find(
                    (model) =>
                      model.providerId === assignment.providerId &&
                      model.modelId === assignment.modelId
                  ) ?? null)

            return (
              <li key={role} className="flex items-center gap-3 py-2">
                <span className="w-20 shrink-0 text-xs text-zinc-300">{agentRoleLabel[role]}</span>
                <select
                  className={cn(selectClass, 'min-w-0 flex-1')}
                  value={
                    assignment ? JSON.stringify([assignment.providerId, assignment.modelId]) : ''
                  }
                  onChange={(event) => onBind(role, event.target.value)}
                  disabled={busy !== null}
                >
                  <option value="">Not assigned</option>
                  {providers.map((provider) => {
                    const list = (byProvider.get(provider.id) ?? []).filter(
                      (model) => model.available
                    )
                    if (list.length === 0) return null

                    return (
                      <optgroup key={provider.id} label={provider.label}>
                        {list.map((model) => (
                          <option
                            key={`${model.providerId}:${model.modelId}`}
                            value={JSON.stringify([model.providerId, model.modelId])}
                          >
                            {model.modelId}
                          </option>
                        ))}
                      </optgroup>
                    )
                  })}
                </select>
                {bound ? (
                  <Badge
                    tone={
                      bound.capability.probedAt === null
                        ? 'neutral'
                        : bound.capability.structuredOutput === 'json_schema'
                          ? 'positive'
                          : 'warning'
                    }
                  >
                    {bound.capability.probedAt === null
                      ? 'not probed'
                      : (bound.capability.structuredOutput ?? 'unknown')}
                  </Badge>
                ) : assignment ? (
                  <Badge tone="danger">unavailable</Badge>
                ) : (
                  <span className="text-[10px] text-zinc-600">—</span>
                )}
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
