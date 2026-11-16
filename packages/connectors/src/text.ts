const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  laquo: '«',
  raquo: '»',
  deg: '°',
  euro: '€',
  pound: '£',
  yen: '¥',
  times: '×'
}

function decodeOnce(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const hex = entity.slice(1).toLowerCase().startsWith('x')
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code)
      }
      return match
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

export function decodeEntities(value: string): string {
  return decodeOnce(decodeOnce(value))
}

/**
 * Deterministic HTML to text. Entity-encoded markup (some boards double
 * encode their payloads) is decoded first so tags still strip correctly.
 */
export function stripHtml(html: string | null | undefined, maxLength = 20_000): string | null {
  if (!html) return null

  const decoded = decodeEntities(html)
  const withoutBlocks = decoded.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  const spaced = withoutBlocks
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
  const text = decodeEntities(spaced.replace(/<[^>]+>/g, ' '))

  const clean = text
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return clean ? clean.slice(0, maxLength) : null
}

/** Accepts ISO strings (with or without offset), date-only strings and epoch seconds/millis. */
export function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null

  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000
    const date = new Date(ms)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }

  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null

  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T00:00:00.000Z`
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)
      ? `${trimmed}Z`
      : trimmed

  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
