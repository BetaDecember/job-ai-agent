import type { Migration } from './001-init'

/**
 * Tailoring keeps the proposal separate from the result. Edits reference the
 * immutable base block and carry their own grounding report, so a rejected
 * sentence stays visible instead of disappearing. `cover_letters` grows the
 * metadata needed for sentence-level provenance without a second table.
 */
export const m005Tailoring: Migration = {
  id: '005_tailoring',
  sql: `
CREATE TABLE IF NOT EXISTS tailoring_sessions (
  id                TEXT PRIMARY KEY,
  job_id            TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  base_variant_id   TEXT NOT NULL REFERENCES resume_variants (id) ON DELETE CASCADE,
  profile_hash      TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'in_review', 'variant_created', 'exported')),
  model             TEXT NOT NULL DEFAULT '',
  grounding_report  TEXT NOT NULL DEFAULT '{}',
  result_variant_id TEXT REFERENCES resume_variants (id) ON DELETE SET NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_tailoring_sessions_job
  ON tailoring_sessions (job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_tailoring_sessions_status
  ON tailoring_sessions (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS tailoring_edits (
  id               TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES tailoring_sessions (id) ON DELETE CASCADE,
  base_block_id    TEXT NOT NULL REFERENCES resume_blocks (id) ON DELETE CASCADE,
  kind             TEXT NOT NULL,
  ordinal          INTEGER NOT NULL,
  original_text    TEXT NOT NULL,
  proposed_text    TEXT NOT NULL,
  rationale        TEXT NOT NULL,
  state            TEXT NOT NULL DEFAULT 'proposed'
                   CHECK (state IN ('proposed', 'accepted', 'declined', 'ungrounded')),
  grounding_report TEXT NOT NULL DEFAULT '{}',
  decided_at       TEXT,
  created_at       TEXT NOT NULL,
  UNIQUE (session_id, base_block_id)
);

CREATE INDEX IF NOT EXISTS ix_tailoring_edits_session
  ON tailoring_edits (session_id, ordinal ASC);

ALTER TABLE cover_letters ADD COLUMN session_id TEXT;
ALTER TABLE cover_letters ADD COLUMN variant_id TEXT REFERENCES resume_variants (id) ON DELETE SET NULL;
ALTER TABLE cover_letters ADD COLUMN subject TEXT NOT NULL DEFAULT '';
ALTER TABLE cover_letters ADD COLUMN sentence_report TEXT NOT NULL DEFAULT '[]';
ALTER TABLE cover_letters ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS ix_cover_letters_session ON cover_letters (session_id);
`
}
