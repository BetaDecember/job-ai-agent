import type { Migration } from './001-init'

/**
 * Application Assist.
 *
 * A session binds one live form to one job. Every control read from the
 * accessibility tree is persisted, including blocked and manual ones, because
 * "what the assistant refused to touch" is part of the audit trail. The audit
 * table is append-only and records every approval and every fill attempt.
 */
export const m006Applications: Migration = {
  id: '006_applications',
  sql: `
CREATE TABLE IF NOT EXISTS application_sessions (
  id            TEXT PRIMARY KEY,
  job_id        TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  url           TEXT NOT NULL,
  page_title    TEXT,
  profile_hash  TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'open'
                CHECK (status IN ('open', 'mapped', 'filling', 'filled', 'closed', 'failed')),
  model         TEXT NOT NULL DEFAULT '',
  mapping_report TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_application_sessions_job
  ON application_sessions (job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_application_sessions_status
  ON application_sessions (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS application_fields (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES application_sessions (id) ON DELETE CASCADE,
  backend_node_id INTEGER NOT NULL,
  node_id         TEXT NOT NULL,
  label           TEXT NOT NULL,
  group_label     TEXT,
  field_type      TEXT NOT NULL,
  required        INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0, 1)),
  options         TEXT NOT NULL DEFAULT '[]',
  proposed_value  TEXT,
  provenance      TEXT NOT NULL DEFAULT 'none'
                  CHECK (provenance IN ('profile', 'answer_bank', 'generated', 'resume', 'none')),
  source_label    TEXT,
  confidence      REAL NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
  state           TEXT NOT NULL DEFAULT 'proposed'
                  CHECK (state IN ('proposed', 'approved', 'rejected', 'filled', 'failed',
                                   'blocked', 'manual')),
  reason          TEXT,
  filled_at       TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (session_id, backend_node_id)
);

CREATE INDEX IF NOT EXISTS ix_application_fields_session
  ON application_fields (session_id, id);
CREATE INDEX IF NOT EXISTS ix_application_fields_state
  ON application_fields (session_id, state);

CREATE TABLE IF NOT EXISTS application_audit (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES application_sessions (id) ON DELETE CASCADE,
  field_id   TEXT REFERENCES application_fields (id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_application_audit_session
  ON application_audit (session_id, created_at ASC);
`
}
