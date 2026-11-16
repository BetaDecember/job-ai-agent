# Backend Schema

## Job AI Agent

**Version:** 1.0
**Last Updated:** October 2026

---

## 1. Architecture Recap

- **Storage:** a single SQLite file via `better-sqlite3` 13, WAL mode.
- **Location:** `app.getPath('userData')/job-ai-agent.db`.
- **Access:** main process only. The renderer has no database handle and no SQL surface over IPC.
- **Migrations:** forward-only, numbered, transaction-wrapped, tracked in `schema_migrations`.
- **Timestamps:** ISO-8601 UTC strings (`TEXT`), produced in one place so comparisons are lexicographic.
- **Identifiers:** UUIDv7 stored as `TEXT`, so insertion order matches creation order.

There is no ORM. Statements are written explicitly and wrapped in typed repository functions in `packages/db`.

---

## 2. Entity Overview

```
                        ┌──────────────┐
                        │   profile    │  single row
                        └──────┬───────┘
                               │ 1
              ┌────────────────┴────────────────┐
              │                                 │
        ┌─────▼──────┐                    ┌─────▼────────┐
        │resume_blocks│  N               │ resume_variants│ N
        └─────┬──────┘                    └─────┬────────┘
              │                                 │
              └────────────┬────────────────────┘
                           │
    ┌──────────────┐       │        ┌──────────────┐
    │saved_searches│       │        │     jobs     │
    └──────┬───────┘       │        └──────┬───────┘
           │ 1             │               │ 1
    ┌──────▼───────┐       │        ┌──────┴───────┐
    │ search_runs  │       │        │job_locations │ N
    └──────────────┘       │        └──────────────┘
                           │
                    ┌──────▼───────┐
                    │ job_matches  │ 1:1 per job/profile
                    └──────────────┘
                           │
        ┌──────────────────┼──────────────────┬────────────────┐
        │                  │                  │                │
  ┌─────▼──────┐   ┌───────▼──────┐   ┌───────▼───────┐  ┌─────▼──────┐
  │cover_letters│   │ applications │   │application_   │  │ job_queue  │
  └────────────┘   └──────────────┘   │   answers     │  └────────────┘
                                      └───────────────┘

  ┌────────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐
  │ connectors │   │  secrets   │   │  settings  │   │agent_runs  │
  └────────────┘   └────────────┘   └────────────┘   └──────┬─────┘
                                                            │ 1
                                                      ┌─────▼──────┐
                                                      │ llm_calls  │ N
                                                      └────────────┘
```

---

## 3. Tables

### 3.1 `profile`

Single-row table. `id` is constrained to `'me'` so a second profile cannot be created by accident.

| Column             | Type    | Notes                                    |
| ------------------ | ------- | ---------------------------------------- |
| `id`               | TEXT PK | always `'me'`                            |
| `full_name`        | TEXT    |                                          |
| `email`            | TEXT    |                                          |
| `phone`            | TEXT    |                                          |
| `headline`         | TEXT    |                                          |
| `summary`          | TEXT    |                                          |
| `city`             | TEXT    |                                          |
| `country_code`     | TEXT    | ISO-3166-1 alpha-2                       |
| `links`            | TEXT    | JSON array of `{ label, url }`           |
| `work_preferences` | TEXT    | JSON: remote/onsite, timezone, seniority |
| `created_at`       | TEXT    |                                          |
| `updated_at`       | TEXT    |                                          |

### 3.2 `resume_variants`

| Column          | Type    | Notes                                      |
| --------------- | ------- | ------------------------------------------ |
| `id`            | TEXT PK |                                            |
| `name`          | TEXT    | e.g. "Base", "Tailored — Stripe"           |
| `source_format` | TEXT    | `pdf` \| `docx` \| `manual` \| `generated` |
| `source_path`   | TEXT    | nullable                                   |
| `is_default`    | INTEGER | 0/1, partial unique index enforces one     |
| `created_at`    | TEXT    |                                            |
| `updated_at`    | TEXT    |                                            |

### 3.3 `resume_blocks`

Granular so the Tailor agent can edit one bullet without rewriting a document.

| Column       | Type                           | Notes                                                                        |
| ------------ | ------------------------------ | ---------------------------------------------------------------------------- |
| `id`         | TEXT PK                        |                                                                              |
| `variant_id` | TEXT FK → `resume_variants.id` | `ON DELETE CASCADE`                                                          |
| `kind`       | TEXT                           | `summary` \| `role` \| `bullet` \| `skill` \| `education` \| `certification` |
| `ordinal`    | INTEGER                        | ordering within kind                                                         |
| `text`       | TEXT                           |                                                                              |
| `meta`       | TEXT                           | JSON: company, title, start, end, evidence spans                             |
| `created_at` | TEXT                           |                                                                              |

### 3.4 `jobs`

| Column             | Type    | Notes                                         |
| ------------------ | ------- | --------------------------------------------- |
| `id`               | TEXT PK |                                               |
| `source`           | TEXT    | connector id, e.g. `greenhouse`               |
| `source_job_id`    | TEXT    | native id at the source                       |
| `title`            | TEXT    |                                               |
| `company`          | TEXT    |                                               |
| `company_slug`     | TEXT    |                                               |
| `url`              | TEXT    |                                               |
| `apply_url`        | TEXT    |                                               |
| `description_text` | TEXT    | nullable until enriched                       |
| `description_html` | TEXT    | nullable, sanitised before storage            |
| `employment_type`  | TEXT    |                                               |
| `salary_min`       | INTEGER |                                               |
| `salary_max`       | INTEGER |                                               |
| `salary_currency`  | TEXT    |                                               |
| `salary_period`    | TEXT    | `year` \| `month` \| `day` \| `hour`          |
| `posted_at`        | TEXT    |                                               |
| `fetched_at`       | TEXT    |                                               |
| `enriched_at`      | TEXT    | null means index-only                         |
| `content_hash`     | TEXT    | detects edited postings                       |
| `raw`              | TEXT    | original JSON, for re-parsing after a bug fix |

Constraints: `UNIQUE (source, source_job_id)`.

Indexes: `(posted_at DESC)`, `(company)`, `(enriched_at)`.

### 3.5 `job_locations`

A posting may have several locations; eligibility is a property of the set, not of one string.

| Column         | Type                | Notes                                                      |
| -------------- | ------------------- | ---------------------------------------------------------- |
| `job_id`       | TEXT FK → `jobs.id` | `ON DELETE CASCADE`                                        |
| `raw`          | TEXT                | the exact string the source returned                       |
| `scope`        | TEXT                | `anywhere` \| `country` \| `region` \| `city` \| `unknown` |
| `country_code` | TEXT                | nullable                                                   |
| `region`       | TEXT                | e.g. `EMEA`, `APAC`, `LATAM`                               |
| `city`         | TEXT                | nullable                                                   |
| `is_primary`   | INTEGER             | 0/1                                                        |

Primary key: `(job_id, raw)`.

### 3.6 `job_matches`

| Column            | Type                | Notes                                          |
| ----------------- | ------------------- | ---------------------------------------------- |
| `id`              | TEXT PK             |                                                |
| `job_id`          | TEXT FK → `jobs.id` | `ON DELETE CASCADE`                            |
| `profile_hash`    | TEXT                | invalidates results when the profile changes   |
| `score`           | INTEGER             | 0–100                                          |
| `verdict`         | TEXT                | `strong` \| `possible` \| `weak` \| `rejected` |
| `rationale`       | TEXT                | one paragraph                                  |
| `matched_signals` | TEXT                | JSON array                                     |
| `missing_signals` | TEXT                | JSON array                                     |
| `model`           | TEXT                | provider/model used, or `heuristic`            |
| `created_at`      | TEXT                |                                                |

Constraint: `UNIQUE (job_id, profile_hash)`.

### 3.7 `cover_letters`

| Column             | Type                | Notes                                |
| ------------------ | ------------------- | ------------------------------------ |
| `id`               | TEXT PK             |                                      |
| `job_id`           | TEXT FK → `jobs.id` | `ON DELETE CASCADE`                  |
| `body`             | TEXT                |                                      |
| `model`            | TEXT                |                                      |
| `grounding_report` | TEXT                | JSON: claims checked, rejected edits |
| `created_at`       | TEXT                |                                      |

### 3.8 `application_answers`

Reusable answers to the questions every form asks.

| Column       | Type    | Notes                                           |
| ------------ | ------- | ----------------------------------------------- |
| `id`         | TEXT PK |                                                 |
| `question`   | TEXT    | canonical form                                  |
| `answer`     | TEXT    |                                                 |
| `tags`       | TEXT    | JSON array: `authorization`, `salary`, `notice` |
| `created_at` | TEXT    |                                                 |
| `updated_at` | TEXT    |                                                 |

### 3.9 `applications`

| Column              | Type                | Notes                                                                                         |
| ------------------- | ------------------- | --------------------------------------------------------------------------------------------- |
| `id`                | TEXT PK             |                                                                                               |
| `job_id`            | TEXT FK → `jobs.id` | `ON DELETE CASCADE`                                                                           |
| `status`            | TEXT                | `prepared` \| `applied` \| `screening` \| `interview` \| `offer` \| `rejected` \| `withdrawn` |
| `applied_at`        | TEXT                | set only by an explicit user action                                                           |
| `resume_variant_id` | TEXT FK             | nullable                                                                                      |
| `cover_letter_id`   | TEXT FK             | nullable                                                                                      |
| `notes`             | TEXT                |                                                                                               |
| `created_at`        | TEXT                |                                                                                               |
| `updated_at`        | TEXT                |                                                                                               |

### 3.10 `job_queue`

| Column          | Type                | Notes                                                     |
| --------------- | ------------------- | --------------------------------------------------------- |
| `id`            | TEXT PK             |                                                           |
| `job_id`        | TEXT FK → `jobs.id` | `ON DELETE CASCADE`                                       |
| `state`         | TEXT                | `pending` \| `running` \| `done` \| `failed` \| `skipped` |
| `stage`         | TEXT                | `enrich` \| `screen` \| `tailor`                          |
| `attempts`      | INTEGER             | default 0                                                 |
| `last_error`    | TEXT                |                                                           |
| `scheduled_for` | TEXT                |                                                           |
| `created_at`    | TEXT                |                                                           |
| `updated_at`    | TEXT                |                                                           |

### 3.11 `saved_searches`

| Column          | Type    | Notes                                               |
| --------------- | ------- | --------------------------------------------------- |
| `id`            | TEXT PK |                                                     |
| `name`          | TEXT    |                                                     |
| `plan`          | TEXT    | JSON `SearchPlan`, compiled output cached alongside |
| `schedule_cron` | TEXT    | nullable — null means on-demand only                |
| `enabled`       | INTEGER | 0/1                                                 |
| `last_run_at`   | TEXT    |                                                     |
| `created_at`    | TEXT    |                                                     |
| `updated_at`    | TEXT    |                                                     |

### 3.12 `search_runs`

| Column            | Type    | Notes                                      |
| ----------------- | ------- | ------------------------------------------ |
| `id`              | TEXT PK |                                            |
| `saved_search_id` | TEXT FK | nullable for ad-hoc runs                   |
| `plan`            | TEXT    | JSON snapshot — the plan may change later  |
| `trigger`         | TEXT    | `manual` \| `schedule`                     |
| `status`          | TEXT    | `running` \| `ok` \| `partial` \| `failed` |
| `started_at`      | TEXT    |                                            |
| `finished_at`     | TEXT    |                                            |
| `found_count`     | INTEGER |                                            |
| `new_count`       | INTEGER |                                            |
| `error`           | TEXT    |                                            |

### 3.13 `connectors`

| Column       | Type    | Notes                                                                                                                  |
| ------------ | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `id`         | TEXT PK | e.g. `greenhouse:stripe`                                                                                               |
| `kind`       | TEXT    | `greenhouse` \| `lever` \| `ashby` \| `workable` \| `remoteok` \| `remotive` \| `arbeitnow` \| `himalayas` \| `adzuna` |
| `slug`       | TEXT    | board slug where applicable                                                                                            |
| `enabled`    | INTEGER |                                                                                                                        |
| `config`     | TEXT    | JSON, non-secret only                                                                                                  |
| `last_ok_at` | TEXT    |                                                                                                                        |
| `last_error` | TEXT    |                                                                                                                        |
| `created_at` | TEXT    |                                                                                                                        |
| `updated_at` | TEXT    |                                                                                                                        |

### 3.14 `secrets`

Ciphertext only. The plaintext never reaches this table.

| Column        | Type    | Notes                                                                 |
| ------------- | ------- | --------------------------------------------------------------------- |
| `id`          | TEXT PK |                                                                       |
| `provider`    | TEXT    | `nvidia-nim` \| `openrouter` \| `adzuna` \| `firecrawl` \| `crawl4ai` |
| `label`       | TEXT    | e.g. `api_key`, `app_id`                                              |
| `ciphertext`  | TEXT    | base64                                                                |
| `iv`          | TEXT    | base64, 12 bytes                                                      |
| `auth_tag`    | TEXT    | base64, 16 bytes                                                      |
| `key_version` | INTEGER | master key rotation                                                   |
| `created_at`  | TEXT    |                                                                       |
| `updated_at`  | TEXT    |                                                                       |

Constraint: `UNIQUE (provider, label)`.

### 3.15 `settings`

| Column       | Type    | Notes                     |
| ------------ | ------- | ------------------------- |
| `key`        | TEXT PK | dotted, e.g. `ui.density` |
| `value`      | TEXT    | JSON-encoded              |
| `updated_at` | TEXT    |                           |

### 3.16 `agent_runs`

| Column        | Type    | Notes                                                                       |
| ------------- | ------- | --------------------------------------------------------------------------- |
| `id`          | TEXT PK |                                                                             |
| `agent`       | TEXT    | `scout` \| `analyst` \| `tailor` \| `writer` \| `copilot` \| `orchestrator` |
| `job_id`      | TEXT    | nullable                                                                    |
| `status`      | TEXT    | `running` \| `ok` \| `failed`                                               |
| `input`       | TEXT    | JSON, redacted                                                              |
| `output`      | TEXT    | JSON                                                                        |
| `started_at`  | TEXT    |                                                                             |
| `finished_at` | TEXT    |                                                                             |
| `error`       | TEXT    |                                                                             |

### 3.17 `llm_calls`

| Column              | Type                      | Notes                                          |
| ------------------- | ------------------------- | ---------------------------------------------- |
| `id`                | TEXT PK                   |                                                |
| `agent_run_id`      | TEXT FK → `agent_runs.id` | `ON DELETE CASCADE`                            |
| `provider`          | TEXT                      |                                                |
| `model`             | TEXT                      |                                                |
| `prompt_tokens`     | INTEGER                   |                                                |
| `completion_tokens` | INTEGER                   |                                                |
| `cost_usd`          | REAL                      | 0 when the model is free or pricing is unknown |
| `latency_ms`        | INTEGER                   |                                                |
| `status`            | TEXT                      | `ok` \| `error` \| `repaired`                  |
| `created_at`        | TEXT                      |                                                |

### 3.18 `schema_migrations`

| Column       | Type    | Notes                       |
| ------------ | ------- | --------------------------- |
| `id`         | TEXT PK | e.g. `001_init`             |
| `checksum`   | TEXT    | detects an edited migration |
| `applied_at` | TEXT    |                             |

---

## 4. Invariants

Enforced in SQL where possible, in repositories otherwise.

1. Exactly one `resume_variants` row may have `is_default = 1` (partial unique index).
2. `profile.id` is always `'me'`.
3. `applications.applied_at` is only set by a user-initiated action, never by an agent.
4. `jobs.description_text` is written at most once per posting unless `content_hash` changes.
5. A `job_matches` row is invalidated by a change to the profile, tracked via `profile_hash`.
6. Plaintext secrets never appear in a column, a log line, or an error string.
7. `search_runs.plan` is an immutable snapshot; later edits to `saved_searches.plan` do not rewrite history.

---

## 5. Migration Policy

- Migrations are numbered `NNN_name` and are append-only. An applied migration is never edited; a follow-up migration corrects it.
- Each migration runs inside a single transaction with `foreign_keys` temporarily deferred where needed.
- `schema_migrations.checksum` is verified on boot. A mismatch means the database was modified outside the app, and the app refuses to start rather than guessing.
- A failed migration rolls back completely and the app surfaces the error instead of continuing on a partial schema.
