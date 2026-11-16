import { m001Init, type Migration } from './001-init'
import { m002Providers } from './002-providers'
import { m003ModelAssignments } from './003-model-assignments'
import { m004Screening } from './004-screening'
import { m005Tailoring } from './005-tailoring'
import { m006Applications } from './006-applications'

/** Ordered, append-only. Never insert or edit a migration that has shipped. */
export const migrations: readonly Migration[] = [
  m001Init,
  m002Providers,
  m003ModelAssignments,
  m004Screening,
  m005Tailoring,
  m006Applications
]

export {
  m001Init,
  m002Providers,
  m003ModelAssignments,
  m004Screening,
  m005Tailoring,
  m006Applications,
  type Migration
}
