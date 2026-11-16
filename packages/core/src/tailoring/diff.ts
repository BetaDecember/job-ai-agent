export type DiffKind = 'equal' | 'insert' | 'delete'

export interface DiffSegment {
  kind: DiffKind
  text: string
}

function tokenize(value: string): string[] {
  return value.match(/\s+|[^\s]+/g) ?? []
}

/**
 * Word-level diff for one resume block. Blocks are short, so the quadratic
 * table is cheap; a 4,000-character block is well under a million cells.
 */
export function diffWords(before: string, after: string): DiffSegment[] {
  const left = tokenize(before)
  const right = tokenize(after)
  const rows = left.length + 1
  const columns = right.length + 1
  const table = Array.from({ length: rows }, () => new Uint32Array(columns))

  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        left[i] === right[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
    }
  }

  const segments: DiffSegment[] = []
  const push = (kind: DiffKind, text: string): void => {
    if (text.length === 0) return
    const last = segments[segments.length - 1]
    if (last?.kind === kind) last.text += text
    else segments.push({ kind, text })
  }

  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      push('equal', left[i] as string)
      i += 1
      j += 1
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      push('delete', left[i] as string)
      i += 1
    } else {
      push('insert', right[j] as string)
      j += 1
    }
  }

  while (i < left.length) {
    push('delete', left[i] as string)
    i += 1
  }
  while (j < right.length) {
    push('insert', right[j] as string)
    j += 1
  }

  return segments
}

export interface DiffSummary {
  added: number
  removed: number
  changed: boolean
}

export function diffSummary(segments: readonly DiffSegment[]): DiffSummary {
  let added = 0
  let removed = 0

  for (const segment of segments) {
    const words = segment.text.trim().split(/\s+/).filter(Boolean).length
    if (segment.kind === 'insert') added += words
    if (segment.kind === 'delete') removed += words
  }

  return { added, removed, changed: added > 0 || removed > 0 }
}
