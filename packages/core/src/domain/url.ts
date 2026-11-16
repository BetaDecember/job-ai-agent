/**
 * URLs that leave the app are untrusted data: they come from job boards and
 * model providers. Only http(s) may be handed to the operating system.
 */
export function isHttpUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function safeHttpUrl(raw: string | null | undefined): string | null {
  return isHttpUrl(raw) ? raw : null
}

/**
 * A job posting can point anywhere. External opens must not reach loopback,
 * the LAN or a credential-bearing URL, even though the browser would handle it.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!isHttpUrl(raw)) return null
  try {
    const url = new URL(raw)
    if (url.username || url.password) return null
    if (isPrivateHostname(url.hostname)) return null
    return raw
  } catch {
    return null
  }
}

const LOOPBACK_NAME = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\])$/i

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.')
  if (parts.length !== 4) return false
  if (!parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false

  const [first, second] = parts.map(Number) as [number, number, number, number]
  if (first === 0 || first === 10 || first === 127) return true
  if (first === 169 && second === 254) return true
  if (first === 172 && second >= 16 && second <= 31) return true
  if (first === 192 && second === 168) return true
  if (first === 100 && second >= 64 && second <= 127) return true
  if (first === 198 && (second === 18 || second === 19)) return true
  // Multicast, reserved and broadcast ranges are not legitimate job pages.
  return first >= 224
}

/**
 * Expand an IPv6 literal into eight 16-bit groups. Returns null when the text
 * is not a valid literal. The URL parser normalises dotted IPv4-mapped forms
 * into hex groups, so both `::ffff:127.0.0.1` and `::ffff:7f00:1` arrive here.
 */
function expandIpv6(raw: string): number[] | null {
  const zone = raw.indexOf('%')
  const address = zone === -1 ? raw : raw.slice(0, zone)
  if (!address.includes(':')) return null

  const halves = address.split('::')
  if (halves.length > 2) return null

  const parseSide = (side: string): number[] | null => {
    if (side === '') return []
    const parts = side.split(':')
    const groups: number[] = []

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index] as string
      if (index === parts.length - 1 && part.includes('.')) {
        const bytes = part.split('.')
        if (bytes.length !== 4) return null
        if (!bytes.every((byte) => /^\d{1,3}$/.test(byte) && Number(byte) <= 255)) return null
        const [a, b, c, d] = bytes.map(Number) as [number, number, number, number]
        groups.push((a << 8) | b, (c << 8) | d)
        continue
      }
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null
      groups.push(Number.parseInt(part, 16))
    }

    return groups
  }

  const head = parseSide(halves[0] ?? '')
  const tail = halves.length === 2 ? parseSide(halves[1] ?? '') : []
  if (!head || !tail) return null

  if (halves.length === 1) return head.length === 8 ? head : null

  const fill = 8 - head.length - tail.length
  if (fill < 0) return null
  return [...head, ...Array<number>(fill).fill(0), ...tail]
}

function isPrivateIpv6(host: string): boolean {
  const groups = expandIpv6(host)
  if (!groups) return false

  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number
  ]

  // Unspecified (::) and loopback (::1).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 <= 1) {
    return true
  }
  if ((g0 & 0xfe00) === 0xfc00) return true // fc00::/7 unique-local
  if ((g0 & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((g0 & 0xff00) === 0xff00) return true // ff00::/8 multicast

  // IPv4-mapped (::ffff:0:0/96) and deprecated IPv4-compatible (::/96).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
    const address = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`
    return isPrivateIpv4(address)
  }

  // 6to4 (2002::/16) embeds the IPv4 address in groups 1 and 2.
  if (g0 === 0x2002) {
    return isPrivateIpv4(`${g1 >> 8}.${g1 & 0xff}.${g2 >> 8}.${g2 & 0xff}`)
  }

  // NAT64 well-known prefix (64:ff9b::/96) embeds the IPv4 address last.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateIpv4(`${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`)
  }

  return false
}

/**
 * Literal-host check for SSRF-sensitive fetches. DNS names that resolve to a
 * private address are out of scope here; the caller must still treat the
 * remote response as untrusted. This blocks the common literal forms.
 */
export function isPrivateHostname(raw: string): boolean {
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (host === '') return true
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host === 'local' || host.endsWith('.local')) return true
  if (host.includes(':')) return isPrivateIpv6(host)
  if (LOOPBACK_NAME.test(host)) return true
  return isPrivateIpv4(host)
}

export interface PublicUrlOptions {
  /** Local development fixtures may use plain http on the loopback interface. */
  allowLoopbackHttp?: boolean
}

/**
 * Remote content is fetched and rendered only from a public https origin. This
 * is stricter than `isHttpUrl`: credentials, plain http and private hosts are
 * refused because those targets can reach the user's machine or LAN.
 */
export function isPublicHttpsUrl(
  raw: string | null | undefined,
  options: PublicUrlOptions = {}
): boolean {
  if (!raw) return false
  try {
    const url = new URL(raw)
    if (url.username || url.password) return false
    if (url.protocol === 'https:') return !isPrivateHostname(url.hostname)
    if (options.allowLoopbackHttp && url.protocol === 'http:') {
      return LOOPBACK_NAME.test(url.hostname)
    }
    return false
  } catch {
    return false
  }
}
