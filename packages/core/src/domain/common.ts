import { z } from 'zod'

/** ISO-8601 timestamp. All timestamps in the app are stored as this. */
export const isoDateTime = z.iso.datetime({ offset: true })
export type IsoDateTime = z.infer<typeof isoDateTime>

export const uuid = z.uuid()
export type Uuid = z.infer<typeof uuid>

export const countryCode = z
  .string()
  .length(2)
  .regex(/^[A-Z]{2}$/, 'Expected an ISO-3166-1 alpha-2 code')

export const continent = z.enum(['AF', 'AN', 'AS', 'EU', 'NA', 'OC', 'SA'])
export type Continent = z.infer<typeof continent>

export const result = <T extends z.ZodType>(value: T) =>
  z.object({ ok: z.literal(true), value }).or(z.object({ ok: z.literal(false), error: z.string() }))
