import type { Rectangle } from 'electron'
import { isPublicHttpsUrl } from '@job-ai/core'

export const APPLICATION_PARTITION = 'persist:jobai-applications'

export interface ApplicationUrlPolicy {
  /**
   * Local Playwright fixtures use plain http on the loopback interface. A
   * packaged build never enables this.
   */
  allowLoopbackHttp?: boolean
}

/**
 * Live application pages must be public https URLs. This prevents a malicious
 * posting from pointing Application Assist at localhost, a router, or another
 * machine on the user's network.
 */
export function isAllowedApplicationUrl(raw: string, policy: ApplicationUrlPolicy = {}): boolean {
  return isPublicHttpsUrl(raw, { allowLoopbackHttp: policy.allowLoopbackHttp === true })
}

/** Renderer rects are CSS pixels, which equal Electron DIP on macOS. */
export function clampApplicationBounds(
  bounds: { x: number; y: number; width: number; height: number },
  content: { width: number; height: number }
): Rectangle | null {
  if (
    ![bounds.x, bounds.y, bounds.width, bounds.height, content.width, content.height].every(
      Number.isFinite
    )
  ) {
    return null
  }
  const x = Math.max(0, Math.min(content.width, Math.round(bounds.x)))
  const y = Math.max(0, Math.min(content.height, Math.round(bounds.y)))
  const width = Math.max(0, Math.min(content.width - x, Math.round(bounds.width)))
  const height = Math.max(0, Math.min(content.height - y, Math.round(bounds.height)))
  if (width < 24 || height < 24) return null
  return { x, y, width, height }
}
