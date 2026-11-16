import { describe, expect, it } from 'vitest'
import { isTrustedRendererUrl } from './sender-trust'

describe('isTrustedRendererUrl', () => {
  it('trusts the production bundle origin only', () => {
    expect(isTrustedRendererUrl('app://bundle/index.html')).toBe(true)
    expect(isTrustedRendererUrl('app://evil/index.html')).toBe(false)
    expect(isTrustedRendererUrl('app://bundle.evil/index.html')).toBe(false)
  })

  it('trusts the dev server origin when one is configured', () => {
    expect(isTrustedRendererUrl('http://localhost:5173/', 'http://localhost:5173')).toBe(true)
    expect(isTrustedRendererUrl('http://localhost:5173/jobs', 'http://localhost:5173')).toBe(true)
    expect(isTrustedRendererUrl('http://localhost:5174/', 'http://localhost:5173')).toBe(false)
    expect(isTrustedRendererUrl('https://example.com/', 'http://localhost:5173')).toBe(false)
  })

  it('does not trust the dev origin outside development', () => {
    expect(isTrustedRendererUrl('http://localhost:5173/')).toBe(false)
  })

  it('rejects non-http schemes and junk', () => {
    expect(isTrustedRendererUrl('file:///etc/passwd')).toBe(false)
    expect(isTrustedRendererUrl('javascript:alert(1)')).toBe(false)
    expect(isTrustedRendererUrl('not a url')).toBe(false)
    expect(isTrustedRendererUrl('')).toBe(false)
    expect(isTrustedRendererUrl(null)).toBe(false)
    expect(isTrustedRendererUrl('https://example.com', 'not a url')).toBe(false)
  })
})
