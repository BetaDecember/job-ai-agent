import { describe, expect, it } from 'vitest'
import { isHttpUrl, isPrivateHostname, isPublicHttpsUrl, safeExternalUrl, safeHttpUrl } from './url'

describe('isHttpUrl', () => {
  it('accepts http and https only', () => {
    expect(isHttpUrl('https://boards.greenhouse.io/acme')).toBe(true)
    expect(isHttpUrl('http://127.0.0.1:8899/')).toBe(true)
    expect(isHttpUrl('HTTPS://EXAMPLE.COM/job')).toBe(true)
  })

  it('rejects everything that could launch another handler', () => {
    expect(isHttpUrl('file:///etc/passwd')).toBe(false)
    expect(isHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isHttpUrl('data:text/html,hello')).toBe(false)
    expect(isHttpUrl('mailto:jobs@example.com')).toBe(false)
    expect(isHttpUrl('ftp://example.com/file')).toBe(false)
    expect(isHttpUrl('not a url')).toBe(false)
    expect(isHttpUrl('')).toBe(false)
    expect(isHttpUrl(null)).toBe(false)
    expect(isHttpUrl(undefined)).toBe(false)
  })
})

describe('safeHttpUrl', () => {
  it('returns the original URL only when it is http(s)', () => {
    expect(safeHttpUrl('https://example.com/job')).toBe('https://example.com/job')
    expect(safeHttpUrl('file:///etc/passwd')).toBeNull()
    expect(safeHttpUrl(undefined)).toBeNull()
  })
})

describe('safeExternalUrl', () => {
  it('opens public http(s) links but never local or credential-bearing ones', () => {
    expect(safeExternalUrl('https://boards.greenhouse.io/acme')).toBe(
      'https://boards.greenhouse.io/acme'
    )
    expect(safeExternalUrl('http://example.com/job')).toBe('http://example.com/job')
    expect(safeExternalUrl('http://127.0.0.1:8080/admin')).toBeNull()
    expect(safeExternalUrl('https://192.168.1.1/')).toBeNull()
    expect(safeExternalUrl('https://user:pass@example.com/job')).toBeNull()
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
  })
})

describe('isPrivateHostname', () => {
  it('recognises loopback, private, link-local and reserved addresses', () => {
    for (const host of [
      'localhost',
      'api.localhost',
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.1',
      '198.18.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'printer.local'
    ]) {
      expect(isPrivateHostname(host), host).toBe(true)
    }
  })

  it('recognises IPv4-mapped and compressed IPv6 private forms', () => {
    for (const host of [
      '::ffff:7f00:1',
      '::ffff:c0a8:0105',
      '::ffff:192.168.1.5',
      '::7f00:1',
      '::ffff:0:0',
      '2002:7f00:1::',
      '64:ff9b::7f00:1',
      'ff02::1'
    ]) {
      expect(isPrivateHostname(host), host).toBe(true)
    }
    expect(isPrivateHostname('::ffff:0808:0808')).toBe(false)
    expect(isPrivateHostname('2002:0808:0808::')).toBe(false)
    expect(isPrivateHostname('64:ff9b::808:808')).toBe(false)
  })

  it('leaves public hostnames alone', () => {
    expect(isPrivateHostname('boards.greenhouse.io')).toBe(false)
    expect(isPrivateHostname('8.8.8.8')).toBe(false)
    expect(isPrivateHostname('2001:4860:4860::8888')).toBe(false)
  })
})

describe('isPublicHttpsUrl', () => {
  it('accepts public https URLs without credentials', () => {
    expect(isPublicHttpsUrl('https://boards.greenhouse.io/acme')).toBe(true)
    expect(isPublicHttpsUrl('https://8.8.8.8/job')).toBe(true)
  })

  it('rejects plain http, private hosts and embedded credentials', () => {
    expect(isPublicHttpsUrl('http://example.com/job')).toBe(false)
    expect(isPublicHttpsUrl('https://127.0.0.1/job')).toBe(false)
    expect(isPublicHttpsUrl('https://192.168.1.4/job')).toBe(false)
    expect(isPublicHttpsUrl('https://[::ffff:7f00:1]/job')).toBe(false)
    expect(isPublicHttpsUrl('https://[::1]/job')).toBe(false)
    expect(isPublicHttpsUrl('https://user:pass@example.com/job')).toBe(false)
    expect(isPublicHttpsUrl('file:///etc/passwd')).toBe(false)
  })

  it('allows loopback http only when explicitly enabled for development', () => {
    expect(isPublicHttpsUrl('http://127.0.0.1:8787/form.html', { allowLoopbackHttp: true })).toBe(
      true
    )
    expect(isPublicHttpsUrl('http://127.0.0.1:8787/form.html')).toBe(false)
    expect(isPublicHttpsUrl('http://10.0.0.2/form.html', { allowLoopbackHttp: true })).toBe(false)
  })
})
