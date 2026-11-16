import { join, normalize, sep } from 'node:path'

export const APP_ASSET_HOST = 'bundle'

/**
 * Map an `app://bundle/...` request to a file inside the renderer root.
 * Percent-encoded traversal is decoded before the containment check, and a
 * malformed escape is a 404 rather than an exception.
 */
export function resolveAppAsset(base: string, requestUrl: string): string | null {
  let url: URL
  try {
    url = new URL(requestUrl)
  } catch {
    return null
  }

  if (url.protocol !== 'app:' || url.hostname !== APP_ASSET_HOST) return null

  let decoded: string
  try {
    decoded = decodeURIComponent(url.pathname)
  } catch {
    return null
  }

  if (decoded.includes('\0')) return null

  const root = normalize(base)
  const file = normalize(join(root, decoded))
  if (file !== root && !file.startsWith(root + sep)) return null
  return file
}
