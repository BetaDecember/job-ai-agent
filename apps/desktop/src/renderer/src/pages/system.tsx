import { useCallback, useEffect, useState } from 'react'
import type { IpcOutput } from '@job-ai/core'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn
} from '@job-ai/ui'

type AppInfo = IpcOutput<'app:info'>

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function shortPath(path: string): string {
  const marker = '/Library/Application Support/'
  const index = path.indexOf(marker)
  return index === -1 ? path : `~/Library/Application Support/${path.slice(index + marker.length)}`
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-800/60 py-2 last:border-0">
      <dt className="shrink-0 text-xs text-zinc-500">{label}</dt>
      <dd
        className={cn(
          'min-w-0 truncate text-right text-xs text-zinc-200 tabular-nums',
          mono && 'font-mono text-[11px]'
        )}
        title={value}
      >
        {value}
      </dd>
    </div>
  )
}

export function SystemPage() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [message, setMessage] = useState('system check')
  const [pong, setPong] = useState<string | null>(null)
  const [pingError, setPingError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const load = useCallback(async () => {
    try {
      const next = await window.jobai.app.info()
      console.info(`[ipc] app:info ok · ${next.version} · ${next.migrations.length} migrations`)
      setInfo(next)
      setLoadError(null)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function sendPing() {
    setPending(true)
    try {
      const result = await window.jobai.app.ping({ message })
      setPong(`${result.reply} — ${result.runtime}`)
      setPingError(null)
      await load()
    } catch (cause) {
      setPingError(cause instanceof Error ? cause.message : String(cause))
      setPong(null)
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-zinc-800 px-6">
        <div className="flex items-center gap-3">
          <h1 className="text-[13px] font-medium text-zinc-200">System check</h1>
          <Badge tone="info">Phase 0</Badge>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Refresh
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-[1180px] space-y-5">
          {loadError ? (
            <div className="rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
              Could not read app info: {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Runtime</CardTitle>
                <CardDescription>Versions reported by the main process</CardDescription>
              </CardHeader>
              <CardContent>
                {info ? (
                  <dl>
                    <Row label="Application" value={`${info.name} ${info.version}`} />
                    <Row label="Electron" value={info.electron} />
                    <Row label="Chromium" value={info.chrome} />
                    <Row label="Node" value={info.node} />
                    <Row label="V8" value={info.v8} />
                    <Row label="Platform" value={`${info.platform} · ${info.arch}`} />
                  </dl>
                ) : (
                  <p className="text-xs text-zinc-600">Reading…</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Database</CardTitle>
                <CardDescription>Single SQLite file in the user data directory</CardDescription>
              </CardHeader>
              <CardContent>
                {info ? (
                  <dl>
                    <Row label="Path" value={shortPath(info.databasePath)} mono />
                    <Row label="Size" value={formatBytes(info.databaseBytes)} />
                    <Row label="Migrations" value={String(info.migrations.length)} />
                    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-800/60 py-2 last:border-0">
                      <dt className="text-xs text-zinc-500">Secrets</dt>
                      <dd>
                        <Badge tone={info.keychainMode === 'keychain' ? 'positive' : 'warning'}>
                          {info.keychainMode}
                        </Badge>
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-zinc-600">Reading…</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Migrations</CardTitle>
                <CardDescription>Applied in order, checksum verified on boot</CardDescription>
              </CardHeader>
              <CardContent>
                {info && info.migrations.length > 0 ? (
                  <ul className="space-y-2">
                    {info.migrations.map((migration) => (
                      <li
                        key={migration.id}
                        className="flex items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2"
                      >
                        <span className="font-mono text-[11px] text-zinc-300">{migration.id}</span>
                        <span className="font-mono text-[10px] text-zinc-600">
                          {migration.checksum.slice(0, 10)}
                        </span>
                        <span className="text-[10px] text-zinc-600 tabular-nums">
                          {migration.appliedAt.slice(0, 19).replace('T', ' ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-zinc-600">No migrations applied.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>IPC round-trip</CardTitle>
                <CardDescription>Validated in both directions by the main process</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2">
                  <input
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && message.trim() && !pending) {
                        void sendPing()
                      }
                    }}
                    className="h-9 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus-visible:border-zinc-700 focus-visible:ring-2 focus-visible:ring-emerald-400/40"
                    placeholder="Message"
                    spellCheck={false}
                  />
                  <Button
                    size="sm"
                    className="h-9"
                    onClick={() => void sendPing()}
                    disabled={pending || message.trim().length === 0}
                  >
                    {pending ? 'Sending…' : 'Send'}
                  </Button>
                </div>

                {pong ? (
                  <p className="rounded-md border border-emerald-900/60 bg-emerald-950/30 px-3 py-2 font-mono text-[11px] text-emerald-300">
                    {pong}
                  </p>
                ) : null}

                {pingError ? (
                  <p className="rounded-md border border-rose-900/60 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-300">
                    {pingError}
                  </p>
                ) : null}

                {!pong && !pingError ? (
                  <p className="text-[11px] text-zinc-600">
                    Sends a typed payload through the preload bridge and back.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Phase 0 exit criteria</CardTitle>
              <CardDescription>What this build is meant to prove</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-xs text-zinc-400 sm:grid-cols-2">
                {[
                  'Window boots with a sandboxed renderer',
                  'Migration applies to a fresh database',
                  'Typed IPC round-trips through the bridge',
                  'Input and output validated against one contract',
                  'Secrets never reach the renderer',
                  'Lint, typecheck and tests green'
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
                    {item}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  )
}
