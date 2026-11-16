import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveAppAsset } from './asset-resolver'

const root = join('/tmp', 'job-ai-renderer')

describe('resolveAppAsset', () => {
  it('resolves files inside the renderer root', () => {
    expect(resolveAppAsset(root, 'app://bundle/index.html')).toBe(join(root, 'index.html'))
    expect(resolveAppAsset(root, 'app://bundle/assets/app.js')).toBe(join(root, 'assets', 'app.js'))
    expect(resolveAppAsset(root, 'app://bundle/assets/app.js?v=1')).toBe(
      join(root, 'assets', 'app.js')
    )
  })

  it('refuses other hosts and schemes', () => {
    expect(resolveAppAsset(root, 'app://evil/index.html')).toBeNull()
    expect(resolveAppAsset(root, 'https://example.com/index.html')).toBeNull()
    expect(resolveAppAsset(root, 'file:///etc/passwd')).toBeNull()
    expect(resolveAppAsset(root, 'not a url')).toBeNull()
  })

  it('refuses encoded traversal and malformed escapes', () => {
    expect(resolveAppAsset(root, 'app://bundle/%2e%2e%2f%2e%2e%2fetc/passwd')).toBeNull()
    expect(resolveAppAsset(root, 'app://bundle/assets/%2e%2e%2f%2e%2e%2fsecret')).toBeNull()
    expect(resolveAppAsset(root, 'app://bundle/..%2f..%2fetc/passwd')).toBeNull()
    expect(resolveAppAsset(root, 'app://bundle/%E0%A4%A')).toBeNull()
    expect(resolveAppAsset(root, 'app://bundle/index%00.html')).toBeNull()
  })

  it('collapses dot segments inside the root instead of escaping it', () => {
    expect(resolveAppAsset(root, 'app://bundle/%2e%2e/%2e%2e/etc/passwd')).toBe(
      join(root, 'etc', 'passwd')
    )
  })
})
