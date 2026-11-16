# Product Requirements Document

## Job AI Agent — Local-First Job Search Workspace

**Version:** 1.0
**Last Updated:** October 2026
**Status:** Approved for Phase 0

---

## 1. Executive Summary

Job AI Agent is a macOS desktop application that runs a small team of AI agents to help one person run a job search end to end: find relevant openings, judge fit, tailor application material, and prepare answers to application questions.

It is **local-first**. Your resume, your profile, your API keys, and every job record live in a SQLite file on your machine. There is no account, no sync, no server of ours. The only outbound traffic is the job boards you choose to query and the model provider you bring.

**Positioning:** not another job board. A workspace that sits between you and the boards.

---

## 2. Problem

A serious job search is repetitive work with a long feedback loop:

1. **Discovery is fragmented.** Openings live across ATS-hosted career pages (Greenhouse, Lever, Ashby, Workable), remote-only aggregators, and regional APIs. "Remote anywhere" roles are spread across all of them. Checking each one by hand is a daily chore.
2. **Filtering is manual.** Most postings are irrelevant, but relevance is only visible after reading the description, which is exactly the expensive part.
3. **Tailoring does not scale.** Each good match wants a slightly different emphasis. Doing it properly takes 30–60 minutes. Doing it badly costs the interview.
4. **Application forms repeat themselves.** The same questions, the same answers, typed again on a different vendor's form.
5. **Nothing is remembered.** Which role was applied to, what was sent, when to follow up — usually a spreadsheet that decays.

Existing tools fix one slice. Boards fix discovery but not tailoring. Resume tools fix tailoring but not discovery. Auto-apply bots optimise volume, which is the wrong objective: applications are a finite, high-stakes resource.

---

## 3. Target User

### 3.1 Primary Persona — "The Deliberate Searcher"

- **Situation:** employed or recently displaced professional running a focused search of 20–100 quality applications, not a spray of 1,000.
- **Technical comfort:** comfortable creating an API key at a provider dashboard, not comfortable with a terminal.
- **Hardware:** an Intel or Apple Silicon Mac, 15–30 GB free disk.
- **Wants:** to stop re-reading junk postings; to apply only where there is a real fit; to never send an application with a claim they cannot back up.
- **Fears:** hallucinated resume content, missing a good role, an agent submitting something on their behalf.

### 3.2 Secondary Persona — "The Career Switcher"

Same workflow, different emphasis: needs the matcher to explain _transferable_ fit, and needs the tailoring step to translate adjacent experience rather than fabricate domain experience.

---

## 4. Product Principles

These are constraints on every feature, not aspirations.

1. **Local-first, BYOM, BYOD.** Bring your own model key. Bring your own data key. Nothing leaves the machine except the specific request you configured.
2. **Deterministic backbone, probabilistic core.** A state machine owns the pipeline. LLMs fill judgements inside it. Models never own control flow.
3. **Grounded output only.** Every claim in generated material must trace to a fact in the profile or resume. Ungrounded proposals are dropped and surfaced, never silently shipped.
4. **Human approval on irreversible actions.** The app never submits an application. It prepares, fills, and waits.
5. **Silent degradation.** A missing key, a dead connector, or a rate limit degrades one capability and says so. It never blocks the whole app.
6. **Explain every score.** A match score without a reason is a liability.

---

## 5. Scope — v1

### 5.1 In scope

| Area               | Requirement                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Profile            | Resume ingest (PDF + DOCX), structured profile editor, target titles, locations, work preferences |
| Model access       | BYOM: NVIDIA NIM and OpenRouter, auto-discovered model catalog, capability probing per model      |
| Data access        | Zero-key default (public ATS + remote aggregators); optional Adzuna; optional scrape providers    |
| Discovery          | Search plans with multiple titles and a location scope; on-demand and scheduled runs              |
| Location engine    | Country / continent / remote-anywhere scopes; remote eligibility parsed from free-text            |
| Matching           | Scored fit with explicit rationale, matched and missing signals, threshold gating                 |
| Tailoring          | Resume variant generation, cover letter generation, both grounded and diffable                    |
| Application assist | Field mapping on live forms via accessibility tree, user-approved fill, answer bank               |
| Tracking           | Application pipeline with status, material sent, and follow-up state                              |
| Cost               | Per-run and per-agent token and cost ledger                                                       |

### 5.2 Explicit non-goals for v1

- **No auto-submit.** Ever. Not a setting.
- **No LinkedIn / Indeed scraping.** Both prohibit it, and both are technically hostile.
- **No account system, cloud sync, or telemetry.**
- **No Windows or Linux builds.** x64 macOS first; arm64 once x64 is signed and stable.
- **No interview preparation, salary negotiation, or networking agents.**
- **No team or multi-user support.**

---

## 6. Success Metrics

| Metric                                                  | Target                                                             |
| ------------------------------------------------------- | ------------------------------------------------------------------ |
| Time from "no profile" to first search result           | < 10 minutes                                                       |
| Search run with 5 sources, 3 titles                     | < 90 seconds                                                       |
| Percent of surfaced postings judged relevant            | > 25% (baseline of manual browsing: ~5%)                           |
| Ungrounded claims surviving into a final cover letter   | 0                                                                  |
| Applications submitted by the agent without user action | 0                                                                  |
| App fully usable with zero API keys                     | Yes — discovery and browsing work; matching degrades to heuristics |

---

## 7. Key User Stories

- As a searcher, I can upload my resume and confirm what the app extracted before it is used.
- As a searcher, I can describe the roles I want in plain language and see the structured search plan it produced before it runs.
- As a searcher, I can target "anywhere remote" roles and trust that country-restricted remote roles are labelled, not silently mixed in.
- As a searcher, I can see why a job scored 82 and which of my skills drove that number.
- As a searcher, I can see a diff of proposed resume edits and reject any line that is not backed by my actual experience.
- As a searcher, I can open a job's apply form, see which field maps to which profile value, approve the fill, and click submit myself.
- As a searcher, I can schedule a nightly search and read a digest in the morning.
- As a searcher, I can see exactly what each run cost in tokens before I run it at scale.

---

## 8. Risks and Mitigations

| Risk                                      | Impact                            | Mitigation                                                                               |
| ----------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------- |
| Hallucinated resume content               | Disqualifying in an interview     | `GroundingChecker` rejects any claim not present in source material                      |
| Prompt injection inside a job description | Agent performs unintended actions | JD never enters a system prompt; no generic tool surface; approval gate before any write |
| Connector breakage (API shape drift)      | Silent empty results              | Offline fixtures per connector; contract assertions; per-source error isolation          |
| Rate limits surprise the user mid-run     | Partial runs                      | Pre-flight cost and quota estimate; per-domain limiter; resumable runs                   |
| Unsigned build breaks Keychain access     | Secrets unusable in dev           | Dev fallback vault; signing is a Phase 7 exit criterion before real keys                 |
| Scope creep toward auto-apply             | Reputational and ethical risk     | Non-goal, stated in product principles and enforced in code review                       |

---

## 9. Release Definition

v1 ships as a signed, notarised x64 `.dmg` that installs and launches on a clean Intel Mac, runs a full search-to-materials loop with two BYOM keys, and passes the Phase 7 security checklist.
