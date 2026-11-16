import type { Migration } from './001-init'

/**
 * Providers and the model cache.
 *
 * No model list is ever shipped: `models` holds what discovery last returned.
 * A row that disappears from discovery is marked unavailable, never deleted, so
 * role assignments survive provider churn. `providers` seeds only endpoint
 * metadata for the two built-ins.
 */
export const m002Providers: Migration = {
  id: '002_providers',
  sql: `
CREATE TABLE IF NOT EXISTS providers (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'custom' CHECK (kind IN ('builtin', 'custom')),
  label       TEXT NOT NULL,
  base_url    TEXT NOT NULL,
  auth_style  TEXT NOT NULL DEFAULT 'bearer' CHECK (auth_style IN ('none', 'bearer', 'header')),
  header_name TEXT,
  models_path TEXT NOT NULL DEFAULT '/models',
  discovery   TEXT NOT NULL DEFAULT 'discover' CHECK (discovery IN ('discover', 'static')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

INSERT OR IGNORE INTO providers
  (id, kind, label, base_url, auth_style, header_name, models_path, discovery, created_at, updated_at)
VALUES
  ('nvidia-nim', 'builtin', 'NVIDIA NIM', 'https://integrate.api.nvidia.com/v1', 'bearer', NULL, '/models', 'discover',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('openrouter', 'builtin', 'OpenRouter', 'https://openrouter.ai/api/v1', 'bearer', NULL, '/models', 'discover',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE TABLE IF NOT EXISTS models (
  provider_id                 TEXT NOT NULL REFERENCES providers (id) ON DELETE CASCADE,
  model_id                    TEXT NOT NULL,
  label                       TEXT,
  available                   INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
  source                      TEXT NOT NULL DEFAULT 'discovered' CHECK (source IN ('discovered', 'declared')),
  context_length              INTEGER,
  supports_tools              INTEGER,
  structured_output           TEXT,
  prompt_price_per_million    REAL,
  completion_price_per_million REAL,
  modality                    TEXT,
  raw_json                    TEXT NOT NULL DEFAULT '{}',
  probe_version               INTEGER,
  probed_at                   TEXT,
  fetched_at                  TEXT NOT NULL,
  expires_at                  TEXT NOT NULL,
  PRIMARY KEY (provider_id, model_id)
);

CREATE INDEX IF NOT EXISTS ix_models_provider ON models (provider_id, available DESC, model_id);
`
}
