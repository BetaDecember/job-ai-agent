import { describe, expect, it } from 'vitest'
import { clampApplicationBounds, isAllowedApplicationUrl } from './application-policy'

describe('isAllowedApplicationUrl', () => {
  it('allows public https only', () => {
    expect(isAllowedApplicationUrl('https://boards.greenhouse.io/acme')).toBe(true)
    expect(isAllowedApplicationUrl('http://127.0.0.1:8787/form.html')).toBe(false)
    expect(isAllowedApplicationUrl('https://127.0.0.1/form.html')).toBe(false)
    expect(isAllowedApplicationUrl('https://192.168.1.20/form.html')).toBe(false)
    expect(isAllowedApplicationUrl('https://user:pass@example.com/form')).toBe(false)
    expect(isAllowedApplicationUrl('file:///tmp/form.html')).toBe(false)
    expect(isAllowedApplicationUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedApplicationUrl('data:text/html,hello')).toBe(false)
    expect(isAllowedApplicationUrl('not a url')).toBe(false)
  })

  it('allows a loopback fixture only when the caller opts in for development', () => {
    expect(
      isAllowedApplicationUrl('http://127.0.0.1:8787/form.html', { allowLoopbackHttp: true })
    ).toBe(true)
    expect(
      isAllowedApplicationUrl('http://10.0.0.5:8787/form.html', { allowLoopbackHttp: true })
    ).toBe(false)
  })
})

describe('clampApplicationBounds', () => {
  const content = { width: 1000, height: 700 }

  it('rounds and clamps to the window content area', () => {
    expect(
      clampApplicationBounds({ x: 10.4, y: 20.6, width: 500.2, height: 400.9 }, content)
    ).toEqual({ x: 10, y: 21, width: 500, height: 401 })
    expect(clampApplicationBounds({ x: 900, y: 650, width: 300, height: 300 }, content)).toEqual({
      x: 900,
      y: 650,
      width: 100,
      height: 50
    })
  })

  it('rejects a panel that is too small or not finite', () => {
    expect(clampApplicationBounds({ x: 0, y: 0, width: 10, height: 10 }, content)).toBeNull()
    expect(
      clampApplicationBounds({ x: Number.NaN, y: 0, width: 300, height: 300 }, content)
    ).toBeNull()
    expect(
      clampApplicationBounds({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 300 }, content)
    ).toBeNull()
  })
})
