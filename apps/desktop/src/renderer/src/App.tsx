import { useState } from 'react'
import { cn } from '@job-ai/ui'
import { ApplicationsPage } from './pages/applications'
import { JobsPage } from './pages/jobs'
import { MaterialsPage } from './pages/materials'
import { ProfilePage } from './pages/profile'
import { SearchPage } from './pages/search'
import { ProvidersPage } from './pages/providers'
import { SystemPage } from './pages/system'

type View = 'search' | 'jobs' | 'materials' | 'profile' | 'applied' | 'providers' | 'system'

const NAV: { id: View | null; label: string; phase: string }[] = [
  { id: 'search', label: 'Search', phase: 'Phase 3' },
  { id: 'jobs', label: 'Jobs', phase: 'Phase 4' },
  { id: 'materials', label: 'Materials', phase: 'Phase 5' },
  { id: 'profile', label: 'Profile', phase: 'Phase 1' },
  { id: 'applied', label: 'Applied', phase: 'Phase 6' },
  { id: 'providers', label: 'Providers', phase: 'Phase 1' },
  { id: 'system', label: 'System', phase: 'Phase 0' }
]

export function App() {
  const [view, setView] = useState<View>('providers')
  const [applicationJobId, setApplicationJobId] = useState<string | null>(null)

  function openApplication(jobId: string): void {
    setApplicationJobId(jobId)
    setView('applied')
  }

  return (
    <div className="flex h-full">
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-zinc-800">
        <div className="flex h-[52px] items-center pl-[78px]">
          <span className="text-[13px] font-semibold tracking-tight">Job AI Agent</span>
        </div>

        <nav className="flex-1 space-y-0.5 px-2 pt-1">
          {NAV.map((item) => {
            const active = item.id !== null && item.id === view
            const enabled = item.id !== null

            return (
              <button
                key={item.label}
                type="button"
                disabled={!enabled}
                onClick={() => item.id && setView(item.id)}
                className={cn(
                  'flex h-8 w-full items-center justify-between rounded-md px-2.5 text-left text-[13px] transition-colors',
                  active
                    ? 'bg-zinc-900 font-medium text-zinc-100'
                    : enabled
                      ? 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                      : 'cursor-default text-zinc-600'
                )}
              >
                <span>{item.label}</span>
                <span className="text-[10px] text-zinc-600">{item.phase}</span>
              </button>
            )
          })}
        </nav>

        <div className="border-t border-zinc-800 p-3">
          <div className="rounded-md border border-zinc-800 bg-zinc-900/40 p-3">
            <p className="text-[11px] font-medium text-zinc-400">Local discovery</p>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
              Run a saved search, then review the postings in Jobs. Nothing is submitted.
            </p>
          </div>
        </div>
      </aside>

      {view === 'search' ? (
        <SearchPage onOpenJobs={() => setView('jobs')} />
      ) : view === 'jobs' ? (
        <JobsPage onApply={openApplication} />
      ) : view === 'materials' ? (
        <MaterialsPage />
      ) : view === 'profile' ? (
        <ProfilePage />
      ) : view === 'applied' ? (
        <ApplicationsPage
          initialJobId={applicationJobId}
          onInitialJobHandled={() => setApplicationJobId(null)}
        />
      ) : view === 'providers' ? (
        <ProvidersPage />
      ) : (
        <SystemPage />
      )}
    </div>
  )
}
