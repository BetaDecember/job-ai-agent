/**
 * Renderer IPC is only trusted from the window we loaded ourselves. The
 * production renderer is served from `app://bundle`; in development it comes
 * from Vite. A remote page must never be able to call privileged handlers.
 */
export function isTrustedRendererUrl(
  raw: string | null | undefined,
  devServerUrl?: string
): boolean {
  if (!raw) return false

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }

  if (url.protocol === 'app:') return url.hostname === 'bundle'
  if (!devServerUrl) return false

  try {
    return url.origin === new URL(devServerUrl).origin
  } catch {
    return false
  }
}
