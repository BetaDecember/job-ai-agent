export interface Migration {
  /** Stable, append-only identifier. Applied migrations are never edited. */
  id: string
  sql: string
}

/**
 * Initial schema.
 *
 * Notes that matter for later phases:
 *  - timestamps are ISO-8601 UTC text so ordering is lexicographic
 *  - ids are UUIDv7 text so insertion order matches creation order
 *  - `jobs` caches descriptions permanently; each posting is fetched once
 *  - `secrets` stores ciphertext only; plaintext never reaches SQLite
 */
export const m001Init: Migration = {
  id: '001_init',
  sql: `
CREATE TABLE IF NOT EXISTS profile (
  id              TEXT PRIMARY KEY CHECK (id = 'me'),
  full_name       TEXT,
  email           TEXT,
  phone           TEXT,
  headline        TEXT,
  summary         TEXT,
  city            TEXT,
  country_code    TEXT,
  links           TEXT NOT NULL DEFAULT '[]',
  work_preferences TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resume_variants (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  source_format TEXT NOT NULL,
  source_path   TEXT,
  is_default    INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_resume_variants_default
  ON resume_variants (is_default) WHERE is_default = 1;

CREATE TABLE IF NOT EXISTS resume_blocks (
  id         TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES resume_variants (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  ordinal    INTEGER NOT NULL DEFAULT 0,
  text       TEXT NOT NULL,
  meta       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_resume_blocks_variant
  ON resume_blocks (variant_id, kind, ordinal);

CREATE TABLE IF NOT EXISTS jobs (
  id               TEXT PRIMARY KEY,
  source           TEXT NOT NULL,
  source_job_id    TEXT NOT NULL,
  title            TEXT NOT NULL,
  company          TEXT NOT NULL,
  company_slug     TEXT,
  url              TEXT NOT NULL,
  apply_url        TEXT,
  description_text TEXT,
  description_html TEXT,
  employment_type  TEXT NOT NULL DEFAULT 'unspecified',
  salary_min       INTEGER,
  salary_max       INTEGER,
  salary_currency  TEXT,
  salary_period    TEXT,
  posted_at        TEXT,
  fetched_at       TEXT NOT NULL,
  enriched_at      TEXT,
  content_hash     TEXT,
  raw              TEXT,
  UNIQUE (source, source_job_id)
);

CREATE INDEX IF NOT EXISTS ix_jobs_posted_at ON jobs (posted_at DESC);
CREATE INDEX IF NOT EXISTS ix_jobs_company ON jobs (company);
CREATE INDEX IF NOT EXISTS ix_jobs_enriched ON jobs (enriched_at);

CREATE TABLE IF NOT EXISTS job_locations (
  job_id       TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  raw          TEXT NOT NULL,
  scope        TEXT NOT NULL,
  work_mode    TEXT NOT NULL DEFAULT 'unspecified',
  country_code TEXT,
  region       TEXT,
  city         TEXT,
  confidence   REAL NOT NULL DEFAULT 0,
  evidence     TEXT,
  is_primary   INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  PRIMARY KEY (job_id, raw)
);

CREATE INDEX IF NOT EXISTS ix_job_locations_scope ON job_locations (scope, country_code);

CREATE TABLE IF NOT EXISTS job_matches (
  id               TEXT PRIMARY KEY,
  job_id           TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  profile_hash     TEXT NOT NULL,
  score            INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  verdict          TEXT NOT NULL,
  rationale        TEXT NOT NULL,
  matched_signals  TEXT NOT NULL DEFAULT '[]',
  missing_signals  TEXT NOT NULL DEFAULT '[]',
  model            TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  UNIQUE (job_id, profile_hash)
);

CREATE INDEX IF NOT EXISTS ix_job_matches_score ON job_matches (profile_hash, score DESC);

CREATE TABLE IF NOT EXISTS cover_letters (
  id               TEXT PRIMARY KEY,
  job_id           TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  body             TEXT NOT NULL,
  model            TEXT NOT NULL,
  grounding_report TEXT NOT NULL DEFAULT '{}',
  created_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_cover_letters_job ON cover_letters (job_id);

CREATE TABLE IF NOT EXISTS application_answers (
  id         TEXT PRIMARY KEY,
  question   TEXT NOT NULL,
  answer     TEXT NOT NULL,
  tags       TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applications (
  id                 TEXT PRIMARY KEY,
  job_id             TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'prepared',
  applied_at         TEXT,
  resume_variant_id  TEXT REFERENCES resume_variants (id) ON DELETE SET NULL,
  cover_letter_id    TEXT REFERENCES cover_letters (id) ON DELETE SET NULL,
  notes              TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_applications_job ON applications (job_id);
CREATE INDEX IF NOT EXISTS ix_applications_status ON applications (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS job_queue (
  id            TEXT PRIMARY KEY,
  job_id        TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  state         TEXT NOT NULL DEFAULT 'pending',
  stage         TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  last_error    TEXT,
  scheduled_for TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_job_queue_state ON job_queue (state, stage, scheduled_for);

CREATE TABLE IF NOT EXISTS saved_searches (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  plan          TEXT NOT NULL,
  schedule_cron TEXT,
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  last_run_at   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS search_runs (
  id              TEXT PRIMARY KEY,
  saved_search_id TEXT REFERENCES saved_searches (id) ON DELETE SET NULL,
  plan            TEXT NOT NULL,
  trigger         TEXT NOT NULL DEFAULT 'manual',
  status          TEXT NOT NULL DEFAULT 'running',
  started_at      TEXT NOT NULL,
  finished_at     TEXT,
  found_count     INTEGER NOT NULL DEFAULT 0,
  new_count       INTEGER NOT NULL DEFAULT 0,
  error           TEXT
);

CREATE INDEX IF NOT EXISTS ix_search_runs_started ON search_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS connectors (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  slug        TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  config      TEXT NOT NULL DEFAULT '{}',
  last_ok_at  TEXT,
  last_error  TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS secrets (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  label       TEXT NOT NULL,
  ciphertext  TEXT NOT NULL,
  iv          TEXT NOT NULL,
  auth_tag    TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (provider, label)
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id          TEXT PRIMARY KEY,
  agent       TEXT NOT NULL,
  job_id      TEXT,
  status      TEXT NOT NULL DEFAULT 'running',
  input       TEXT,
  output      TEXT,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  error       TEXT
);

CREATE INDEX IF NOT EXISTS ix_agent_runs_started ON agent_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS llm_calls (
  id                TEXT PRIMARY KEY,
  agent_run_id      TEXT REFERENCES agent_runs (id) ON DELETE CASCADE,
  provider          TEXT NOT NULL,
  model             TEXT NOT NULL,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd          REAL NOT NULL DEFAULT 0,
  latency_ms        INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'ok',
  created_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_llm_calls_run ON llm_calls (agent_run_id);
CREATE INDEX IF NOT EXISTS ix_llm_calls_created ON llm_calls (created_at DESC);
`
}
