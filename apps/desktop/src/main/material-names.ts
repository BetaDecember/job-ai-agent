export function slug(value: string): string {
  return (
    value
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'material'
  )
}

/**
 * Company names often appear in variant names ("Lemon.io DevOps 2026").
 * Prefix the company only when the label does not already start with it.
 */
export function materialFileName(company: string, label: string, extension: string): string {
  const companySlug = slug(company)
  const labelSlug = slug(label)
  const base = labelSlug.startsWith(companySlug) ? labelSlug : `${companySlug}-${labelSlug}`
  return `${base}.${extension}`
}
