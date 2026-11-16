# Implementation Plan

## Job AI Agent

**Version:** 1.0
**Last Updated:** November 2026

**Estimated Timeline:** 8–10 weeks (part-time with AI assistance)

---

## 1. Phased Roadmap

| Phase | Focus              | Duration   | Exit milestone                                                               |
| ----- | ------------------ | ---------- | ---------------------------------------------------------------------------- |
| 0     | Foundations        | Week 1     | Window boots, migrations apply, typed IPC round-trips, gates green           |
| 1     | Profile + BYOM     | Weeks 2–3  | Resume parses to structured blocks; keys stored encrypted; models discovered |
| 2     | Search engine      | Week 4     | A plan compiles and runs index → filter → enrich against fixtures            |
| 3     | Connectors         | Week 5     | All sources pass offline contract tests; errors isolated per source          |
| 4     | Screening          | Week 6     | Scored jobs with rationale; zero ungrounded claims                           |
| 5     | Tailoring          | Week 7     | Approved variants and cover letters export to DOCX/PDF                       |
| 6     | Application assist | Week 8     | AX-tree mapping, approved fill, never submits                                |
| 7     | Hardening          | Weeks 9–10 | Signed and notarised x64 DMG                                                 |

Phases 2 and 3 overlap: the planner is written against a connector interface, then filled in.

---

## 2. Phase 0 — Foundations

**Goal:** prove the skeleton end to end. Nothing here is throwaway.

### 2.1 Deliverables

- [x] pnpm workspace + Turborepo, TypeScript 5.9.3 strict, ESLint 10 flat config, Prettier
- [x] `docs/01`–`06`
- [x] `packages/core` — domain types, Zod schemas, IPC contract, remote-scope parser
- [x] `packages/db` — connection, migration runner, `001_init` schema, settings repository
- [x] `apps/desktop` — electron-vite 6, Electron 45, React 19, Tailwind 4, shadcn-style primitives
- [x] Typed IPC: one contract, validated input and output, enumerated `contextBridge` surface
- [x] Shell UI showing app info, database path, applied migrations, and a live ping
- [x] `packages/llm`, `connectors`, `agents`, `ui` scaffolds so the graph is real

### 2.2 Verification

```
pnpm lint && pnpm typecheck && pnpm test
pnpm dev   # window opens, migration count > 0, ping returns
```

### 2.3 Non-negotiables established now

- Renderer runs `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`
- No generic `invoke` on the bridge
- Every IPC payload validated in both directions
- Migrations transaction-wrapped and checksum-verified

---

## 3. Phase 1 — Profile and BYOM

### 3.1 Resume ingest

- PDF text extraction with `pdfjs-dist`; DOCX with `mammoth`
- Heuristic segmentation into `resume_blocks` (summary, roles, bullets, skills, education)
- Extraction preview: every field editable before it is committed
- Evidence spans stored so a claim can be traced back to the source sentence
- Failure mode: an unparseable resume falls back to manual block entry, never a blank screen

### 3.2 Profile

- Structured editor bound to `profile`
- Target titles (many), location scope, work preferences
- Onboarding generates the **Global Remote** preset from the user's own titles — no hardcoded seed titles

### 3.3 Secrets

- `@napi-rs/keyring` master key → AES-256-GCM per secret
- Dev fallback vault, clearly labelled in UI, used when unsigned
- Rotation path via `key_version`

### 3.4 Model access

- `nvidia-nim` adapter: discover `/v1/models`, probe each model once with a 1-token call
- `openrouter` adapter: read `/api/v1/models`, use `supported_parameters` and pricing directly
- Custom OpenAI-compatible providers with presets, bearer/header auth, and optional static model lists
- Capability record per model: structured output path, context length, pricing, tool support
- Per-agent model selection (Scout / Analyst / Tailor / Writer / Copilot)
- Cost ledger writes to `llm_calls`

### 3.5 Exit criteria

Resume uploads and parses; keys round-trip through the vault and never appear in logs; the built-in providers list models with live pricing; a custom OpenAI-compatible provider can be added and either discovers models or accepts declared ids; a probe result is cached and reused on restart.

---

## 4. Phase 2 — Search Engine

### 4.1 Location engine

- `parseRemoteScope(raw)` → `RemoteScope` with a confidence and the matched fragment
- `LocationScope` matching: anywhere, country, continent, city, freeform
- `unknown` ranked below confirmed, never coerced to `anywhere`
- Unit tests covering `"Remote (US)"`, `"Remote - EMEA"`, `"Worldwide"`, `"Hybrid — Berlin"`, `"Remote (Canada, US)"`, bare `"Remote"`

### 4.2 Plan compiler

- `SearchPlan` → `QueryTarget[]`
- Global datasets: one fetch, filter locally
- Country-scoped APIs: one target per country, with a pre-flight cost estimate
- Dedupe across sources by normalised URL and by `(company, title)`

### 4.3 Two-phase pipeline

- Phase A: index-only fetch, cheap filters, persistence
- Phase B: enrich survivors through the scrape ladder
- Permanent description cache keyed by `content_hash`
- Resumable: an interrupted run continues from `job_queue`

### 4.4 Exit criteria

A plan compiles to targets; fixtures flow index → filter → enrich with correct scope classification; an interrupted run resumes.

---

## 5. Phase 3 — Connectors

### 5.1 Keyless sources

| Source     | Endpoint                                                          |
| ---------- | ----------------------------------------------------------------- |
| Greenhouse | `boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=false`    |
| Lever      | `api.lever.co/v0/postings/{slug}?mode=json` and `api.eu.lever.co` |
| Ashby      | `api.ashbyhq.com/posting-api/job-board/{slug}`                    |
| Workable   | `apply.workable.com/api/v1/widget/accounts/{slug}?details=true`   |
| RemoteOK   | `remoteok.com/api`                                                |
| Remotive   | `remotive.com/api/remote-jobs`                                    |
| Arbeitnow  | `arbeitnow.com/api/job-board-api`                                 |
| Himalayas  | `himalayas.app/jobs/api`                                          |

### 5.2 Keyed source

- Adzuna: `api.adzuna.com/v1/api/jobs/{country}/search/{page}`, 18 country codes, 50 results per page, snippet-only descriptions requiring enrichment, attribution requirement

### 5.3 Scrape ladder

- Tier S — local static: `cheerio` → `@mozilla/readability` → `turndown`. No key, no cost.
- Tier B — hosted: Firecrawl or Crawl4AI Cloud behind one `ScrapeProvider` interface
- Tier I — Electron `WebContentsView` with CDP
- Tier I+ — Browser Use Cloud, optional, for stealth and CAPTCHA cases only

### 5.4 Exit criteria

Every connector passes against recorded fixtures with no network; a failing source marks itself degraded without failing the run; the limiter prevents bursts.

---

## 6. Phase 4 — Screening

- Deterministic pre-filter: seniority band, must-have skills, timezone overlap
- Analyst agent returns schema-validated score plus rationale
- Structured-output ladder: `json_schema` → forced tool call → text + repair
- `GroundingChecker` drops ungrounded signals
- Match invalidation on profile change via `profile_hash`
- Threshold gating feeds `job_queue`

**Exit:** identical input produces an identical score; a malformed model response degrades to heuristic scoring and says so.

---

## 7. Phase 5 — Tailoring

- [x] Tailor agent proposes **edits**, not rewrites
- [x] GroundingChecker on every proposed sentence; rejects are surfaced, not hidden
- [x] Line-by-line diff with per-change approval
- [x] Writer agent produces cover letters with sentence-level provenance
- [x] Export to DOCX and PDF
- [x] Variants are new records; the base resume is immutable

**Exit:** no fact appears in output that cannot be traced to a source block; exports open correctly in Word and Preview.

**Status (November 2026):** live-validated against a local OpenAI-compatible provider. A grounded
summary edit was accepted, a deliberately invented bullet was persisted as `ungrounded` and could
not be accepted, an 18-block variant was created without changing the base resume, and a
seven-sentence cover letter carried provenance for every sentence. DOCX and PDF exports for both
materials opened correctly in Quick Look and Preview; DOCX content was also verified with macOS
`textutil`. Microsoft Word and Pages were both blocked by their first-run/licensing screens on this
machine, so OOXML validity was confirmed through those system renderers instead.

---

## 8. Phase 6 — Application Assist

- [x] `WebContentsView` in a dedicated session partition, no preload
- [x] `webContents.debugger` attached; `Accessibility.getFullAXTree` as the page representation
- [x] Copilot agent maps AX nodes to profile fields and answer-bank entries
- [x] Field-by-field approval panel with provenance and confidence
- [x] Deterministic fill via CDP once approved
- [x] **No submit, no CAPTCHA solving, no terms acceptance**
- [x] Every filled field written to the audit trail

**Exit:** a real ATS form maps correctly; nothing is submitted; rejected fields are untouched.

**Status (November 2026):** live-validated against a local ATS fixture served at
`http://127.0.0.1:8899/`. The fixture exercises text, email, tel, URL, number, date, textarea,
select, radio, checkbox, file, CAPTCHA, consent, sensitive, and unsupported controls. A clean
capture produced 31 controls: 19 proposed, 5 manual, and 7 blocked. The blocked set correctly
included terms, background check, SSN, date of birth, gender, CAPTCHA, and “I’m not a robot”.
Native Chrome roles were handled: date inputs map through the `Date` role, file inputs through a
`button` role that resolves to `file`, and date pseudo-elements are skipped so Day/Month/Year parts
do not become fake fields.

Bulk approval accepted 18 fields; `Fill 18 approved` wrote all 18 and verified each DOM value.
GitHub (rejected), Tagline (manual, over `maxlength`), pronouns (unsupported), the file input, all
consent and CAPTCHA controls, and every sensitive/demographic control remained untouched. The page
reported `window.__submitted === false` and `window.__submitClicks === 0`. The audit trail holds
18 `approved`, one `fill_started`, and 18 `filled` rows, so every write is attributable to an
approval. Answer-bank add, edit, and delete were exercised through the UI. `Mark as applied`
recorded `applied_at` and a `mark_applied` audit row without submitting anything. A `mailto:` link
and a `window.open` call were blocked and audited as `navigation_blocked` and `window_blocked`; a
`file:///etc/passwd` link was refused by Chromium before Electron’s navigation guard, and a
temporary job with a non-http(s) `apply_url` was refused at `applications:open`.

Caveats: mapping ran through local rules because no Copilot role is assigned, and the CDP/AX path
has not yet been exercised against a real third-party ATS or inside iframes. The fixture logs an
Electron insecure-CSP warning because it is a local page without a CSP; that warning is expected.

---

## 9. Phase 7 — Hardening

- [x] `electron-builder` dmg, `arch: ["x64"]`
- [x] Unsigned x64 DMG built and launched from the mounted image for local use
- [x] Hardened runtime, entitlements, and `keychain-access-groups` configured
- [ ] Developer ID signing and notarisation — **blocked: no Apple Developer ID identity or notary profile**
- [ ] Verify the master key survives an update — **blocked with signing**
- [x] Security review: IPC surface, CSP, session partitions, secret logging
- [x] E2E smoke via `playwright._electron.launch()` — reuses Electron's Chromium, no browser download
- [x] Embedded and nested iframe validation
- [x] Performance check against the budgets in `02-technical-requirements.md`
- [x] Real-ATS mapping evidence (Greenhouse, Lever, Ashby)
- [x] Optional `electron-updater` — intentionally not shipped, no update channel

**Exit:** signed DMG installs and launches on a clean Intel Mac; real keys work in the signed build.

**Status (November 2026):** hardening is complete apart from signing. Lint, typecheck, 283 tests, and
the production build pass. The Playwright smoke test passes 7/7 checks, the iframe fixture passes
10/10 checks, and all four measured performance budgets pass (cold start 1177 ms, fresh migration
16 ms, renderer JS gzip 207 KB, idle memory 338.2 MB). An unsigned x64 DMG was built and launched
successfully from the mounted image with an isolated profile for local desktop use. Live mapping was
validated against Greenhouse, Lever, and Ashby without filling or submitting anything; the Ashby
demographic controls are now all blocked. The signed DMG remains blocked because this machine has 0
valid code-signing identities and no `notarytool` keychain profile. See `docs/07-hardening.md` for
the full findings, evidence, and residual risks.

---

## 10. Deferred Beyond v1

- Windows and Linux builds
- `arm64` universal binary
- Light mode
- Interview prep and salary negotiation agents
- Multi-profile support
- Resume template gallery

---

## 11. Standing Rules

1. No file over 500 lines in `packages/*/src` or `apps/desktop/src`, except the two documented
   lookup-table exemptions in `docs/02-technical-requirements.md` §9.
2. No new runtime (Python, Rust, Go) without re-opening the disk and packaging budget.
3. No hardcoded model list — discovery or explicit user declaration is the only source of truth.
4. No new IPC channel without a contract entry and a round-trip test.
5. Connector tests never touch the network.
6. The submit button belongs to the user, permanently.
