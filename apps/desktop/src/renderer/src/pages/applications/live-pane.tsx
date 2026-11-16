import { useEffect, useRef } from 'react'
import { Button } from '@job-ai/ui'
import { errorText } from './status'

/**
 * The WebContentsView is positioned by the main process. This pane only
 * reports where it is, so the live page always lines up with the workspace
 * at any window size. Reporting null hides the page without closing it.
 */
export function LivePane({
  sessionId,
  active,
  hasSession,
  onOpenFresh,
  onError
}: {
  sessionId: string | null
  active: boolean
  hasSession: boolean
  onOpenFresh: () => void
  onError: (message: string) => void
}) {
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!sessionId || !active) return
    const element = frame.current
    if (!element) return

    let raf = 0
    let disposed = false

    const send = (): void => {
      if (disposed || !frame.current) return
      const rect = frame.current.getBoundingClientRect()
      if (rect.width < 24 || rect.height < 24) {
        void window.jobai.applications.bounds({ sessionId, bounds: null }).catch(() => undefined)
        return
      }
      void window.jobai.applications
        .bounds({
          sessionId,
          bounds: {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          }
        })
        .catch((cause: unknown) => onError(errorText(cause)))
    }

    const schedule = (): void => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(send)
    }

    const observer = new ResizeObserver(schedule)
    observer.observe(document.documentElement)
    observer.observe(element)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)

    send()

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      void window.jobai.applications.bounds({ sessionId, bounds: null }).catch(() => undefined)
    }
  }, [sessionId, active, onError])

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
      <div ref={frame} className="absolute inset-0" />
      {!active ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950 p-8 text-center">
          <span className="text-2xl text-zinc-700">▤</span>
          <p className="text-sm font-medium text-zinc-300">
            {hasSession ? 'The live form is not open' : 'No application form is open'}
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-zinc-600">
            {hasSession
              ? 'This session still has its saved field map and audit trail. Open a fresh form to capture the current page again.'
              : 'Pick a session on the left, or start from a job in Jobs with “Application Assist”.'}
          </p>
          {hasSession ? (
            <Button variant="outline" size="sm" onClick={onOpenFresh}>
              Open a fresh form
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
