import type { Migration } from './001-init'

/**
 * One model per agent role.
 *
 * The composite foreign key points at the model cache, so an assignment can
 * only reference a model the app has actually seen. Models are marked
 * unavailable rather than deleted on provider churn, which keeps the binding
 * intact; deleting a whole provider cascades and clears its assignments.
 */
export const m003ModelAssignments: Migration = {
  id: '003_model_assignments',
  sql: `
CREATE TABLE IF NOT EXISTS model_assignments (
  role        TEXT PRIMARY KEY CHECK (role IN ('scout', 'analyst', 'tailor', 'writer', 'copilot')),
  provider_id TEXT NOT NULL,
  model_id    TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  FOREIGN KEY (provider_id, model_id) REFERENCES models (provider_id, model_id) ON DELETE CASCADE
);
`
}
