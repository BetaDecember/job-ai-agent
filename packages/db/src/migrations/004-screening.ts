import type { Migration } from './001-init'

/**
 * Screening metadata that is not part of the original match row. `scorer`
 * distinguishes a model result from the deterministic fallback, and
 * `grounding_report` records what the checker dropped.
 */
export const m004Screening: Migration = {
  id: '004_screening',
  sql: `
ALTER TABLE job_matches ADD COLUMN scorer TEXT NOT NULL DEFAULT 'model'
  CHECK (scorer IN ('model', 'heuristic'));

ALTER TABLE job_matches ADD COLUMN grounding_report TEXT NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS ix_job_matches_created ON job_matches (created_at DESC);
`
}
