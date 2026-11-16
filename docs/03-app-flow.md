# Application Flow

## Job AI Agent

**Version:** 1.0
**Last Updated:** October 2026

---

## 1. Primary Loop

The whole product is one loop. Everything else is support for it.

```
   ┌──────────────────────────────────────────────────────────────┐
   │                                                              │
   ▼                                                              │
Profile ──► Search Plan ──► Discover ──► Screen ──► Tailor ──► Prepare ──► Apply
   ▲             │              │           │          │           │         │
   │             │              │           │          │           │         │
   └─────────────┴──────────────┴───────────┴──────────┴───────────┘         │
                          feedback improves ranking                         │
                                                                             ▼
                                                                        Tracked
```

Five stages, three of them automated, two of them gated on the user.

---

## 2. First Run — Onboarding

```
Launch
  │
  ├─► Welcome: what this is, what it sends, what it never does
  │
  ├─► Resume upload
  │     ├─ PDF  → pdfjs-dist  → text layer
  │     ├─ DOCX → mammoth     → structured text
  │     └─ Extraction preview: every field editable before use
  │           • name, contact, links
  │           • roles, companies, dates
  │           • skills with evidence (the phrase they came from)
  │
  ├─► Target roles
  │     └─ one or more titles → generates the "Global Remote" preset
  │
  ├─► Location preference
  │     ├─ Remote anywhere
  │     ├─ Remote in a country
  │     ├─ A continent
  │     └─ A city
  │
  ├─► Model access (BYOM)
  │     ├─ paste NVIDIA NIM key  → discover /v1/models → probe
  │     ├─ paste OpenRouter key  → discover /api/v1/models → read capabilities
  │     └─ choose a model per agent
  │
  └─► Data access (optional)
        ├─ Adzuna app_id + app_key → raises per-country coverage
        └─ Firecrawl or Crawl4AI key → unlocks JS-rendered pages
```

**Gate:** the app is fully usable after the model step. Data keys are an upgrade, not a requirement. With zero keys anywhere, discovery still works against the keyless sources and matching falls back to deterministic scoring.

---

## 3. Building a Search Plan

The user can build a plan structurally or describe it in words.

```
"remote senior backend roles in europe, posted this week"
                    │
                    ▼
        ┌───────────────────────┐
        │  Plan drafter (LLM)   │
        └───────────────────────┘
                    │
                    ▼
        SearchPlan {
          titles: ["Senior Backend Engineer",
                   "Staff Software Engineer"]
          titleMode: "any"
          location: { kind: "continent", continent: "EU" }
          datePosted: "7d"
          sources: ["greenhouse","lever","ashby","workable",
                    "remoteok","remotive","arbeitnow","himalayas"]
          maxPerSource: 200
        }
                    │
                    ▼
        ┌───────────────────────┐
        │  Confirmation card    │   ← MANDATORY
        │  expected volume      │
        │  quirks of the plan   │
        └───────────────────────┘
                    │
                    ▼
                 Execute
```

A natural-language plan **never executes without confirmation**. The drafted plan is shown as an editable card, and any ambiguity (e.g. "Europe" — continent or EU?) is resolved into an explicit choice before running.

---

## 4. Discovery Pipeline

Two phases, because descriptions are expensive and most postings are irrelevant.

```
              SearchPlan
                  │
                  ▼
        ┌──────────────────┐
        │  Plan compiler   │
        └──────────────────┘
                  │
        ┌─────────┴─────────┐
        │                   │
        ▼                   ▼
 Global datasets      Country-scoped APIs
 (1 fetch, filter     (1 call per country)
  locally)                   │
        │                   │
        └─────────┬─────────┘
                  ▼
        ┌──────────────────┐
        │ PHASE A — INDEX  │  titles, company, location,
        │ no descriptions  │  url, posted date
        └──────────────────┘
                  │
                  ▼
        ┌──────────────────┐
        │  Cheap filters   │  title match, location scope,
        │                  │  date, dedupe, blocked slugs
        └──────────────────┘
                  │
                  ▼
        ┌──────────────────┐
        │ PHASE B — ENRICH │  full description, only for
        │  survivors only  │  postings past the filter
        └──────────────────┘
                  │
                  ▼
        ┌──────────────────┐
        │  Persist + cache │  each posting fetched once, ever
        └──────────────────┘
```

**Why two phases:** a run that pulls 400 postings may only need to read 40 descriptions. Phase A is cheap and parallel. Phase B hits the scrape ladder and the budget.

---

## 5. Location Resolution

Location is the highest-risk part of discovery, because bad location data produces insulting results.

```
raw location text from the source
        │
        ▼
┌──────────────────────────┐
│ Remote-eligibility parse │
└──────────────────────────┘
        │
        ├─ "Remote"                         → anywhere
        ├─ "Remote (US)" / "US only"        → country: US
        ├─ "Remote - EMEA" / "EU remote"    → region: EMEA
        ├─ "Remote (Canada, US)"            → country set
        ├─ "Hybrid — Berlin"                → onsite-ish, city known
        └─ "Worldwide" / "Anywhere"         → anywhere
        │
        ▼
   match against the plan's LocationScope
        │
        ├─ compatible    → include, labelled
        ├─ incompatible  → exclude
        └─ unknown       → include, labelled "eligibility unverified",
        │                  ranked below confirmed matches
        ▼
```

`unknown` is never silently treated as `anywhere`. A country-restricted remote role must never be presented as open to everyone.

---

## 6. Screening

```
posting (index + description)
        │
        ▼
┌───────────────────────┐
│  Deterministic pre-   │  hard requirements: seniority band,
│  filter               │  must-have skills, timezone overlap
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│  Analyst agent (LLM)  │  score 0–100 + rationale
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│  Schema validate      │  reject malformed output
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│  Rationale render     │  matched signals, missing signals,
│                       │  confidence, model used
└───────────────────────┘
        │
        ├─ score ≥ threshold → queue for tailoring
        └─ score < threshold → filed, visible, not queued
```

The user sees _why_. A score with no explanation is treated as a bug.

---

## 7. Tailoring

```
selected job + profile + resume
        │
        ▼
┌────────────────────────┐
│  Tailor agent          │   proposes edits, not a rewrite of
│  (strong model)        │   the whole document
└────────────────────────┘
        │
        ▼
┌────────────────────────┐
│  GroundingChecker      │   every proposed sentence must map to
│                        │   a fact present in profile or resume
└────────────────────────┘
        │
        ├─ grounded    → keep
        └─ ungrounded  → drop, log, show in a "rejected" drawer
        │
        ▼
┌────────────────────────┐
│  Diff view             │   side-by-side, line by line,
│                        │   approve / reject per change
└────────────────────────┘
        │
        ▼
   Resume variant + cover letter (DOCX / PDF)
```

The user approves line by line. Nothing is overwritten in place; variants are new records.

---

## 8. Application Assist

The only stage that touches a live website, and the only stage where the app cannot predict the layout.

```
select a job → "Open application form"
        │
        ▼
┌──────────────────────────────────┐
│ WebContentsView                  │  separate session partition,
│ loads the apply URL              │  no preload, no Node
└──────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────┐
│ CDP: Accessibility.getFullAXTree │  the page as an agent reads it
└──────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────┐
│ Copilot agent                    │  map AX nodes → profile fields,
│ (balanced model)                 │  propose answers from the bank
└──────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────┐
│ Field-by-field approval panel    │  mapped value, confidence,
│                                  │  source ("profile", "answer bank",
│                                  │  "generated")
└──────────────────────────────────┘
        │
        ├─ user approves a field  → deterministic fill via CDP
        └─ user rejects a field   → left untouched
        │
        ▼
   ⛔ STOP. The user reviews and clicks Submit.
```

**Hard rule:** the agent fills inputs. It never clicks a submit control, never solves a CAPTCHA, and never accepts terms. Any action that commits data to a third party is the user's.

---

## 9. Scheduled Runs

```
saved search (plan + cron + threshold)
        │
        ▼
   node-cron fires in the main process
        │
        ▼
   run pipeline in the background, no window required
        │
        ├─ new postings above threshold → notification + digest
        ├─ quota nearly exhausted      → skip run, warn, keep the schedule
        └─ provider unreachable        → mark run degraded, retry next window
        │
        ▼
   digest screen: new roles, score changes, expiring postings
```

Schedules degrade rather than fail. A skipped run is reported, never silently dropped.

---

## 10. Failure Paths

| Failure                      | User-visible behaviour                                                           |
| ---------------------------- | -------------------------------------------------------------------------------- |
| Model key invalid            | Banner names the provider; matches fall back to deterministic scoring            |
| Model returns malformed JSON | One repair attempt, then the posting is marked "screening failed"                |
| A connector changes its API  | That source is marked degraded; other sources still run                          |
| Rate limit reached           | Run pauses, shows the reset window, resumes or is resumable                      |
| SQLite write fails           | App refuses to continue; no partial writes are presented as success              |
| Scrape ladder exhausted      | Posting kept index-only, clearly flagged as "description unavailable"            |
| Keychain unavailable         | Dev fallback vault, visibly labelled, secrets not persisted to disk in plaintext |
