# UI/UX Design Brief

## Job AI Agent

**Version:** 1.0
**Last Updated:** October 2026

---

## 1. Design Intent

This is an instrument, not a marketplace. The user is conducting a search with high stakes per action, so the interface optimises for **legibility of judgement** rather than for browsing pleasure.

Three feelings, in order:

1. **Quiet.** A dense information tool should recede. Chrome is neutral, surfaces are flat, borders do the dividing.
2. **Deliberate.** Every consequential action has a moment of friction — a confirmation, a diff, a checkbox. Friction is a feature at submit time.
3. **Honest.** When something is degraded, unknown, or estimated, it says so in place. No false confidence.

Explicitly **not**: gamified, celebratory, progress-bar-driven, or dashboard-decorated. No confetti on application count. No "AI magic" shimmer.

---

## 2. Visual Language

| Token          | Value                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| Base surface   | `zinc-950` (dark default) with `zinc-900` panels                                                       |
| Border         | `zinc-800`, 1px, no shadow                                                                             |
| Primary text   | `zinc-100`                                                                                             |
| Secondary text | `zinc-400`                                                                                             |
| Muted text     | `zinc-500`                                                                                             |
| Accent         | `emerald-400` — used only for positive state and primary action                                        |
| Warning        | `amber-400` — degraded source, unverified eligibility                                                  |
| Danger         | `rose-400` — destructive, rejected, failed                                                             |
| Info           | `sky-400` — cost, quota, model metadata                                                                |
| Radius         | 6px controls, 10px panels                                                                              |
| Type           | UI: system sans (`-apple-system`, `Inter`). Data and scores: tabular numerals. Code and IDs: monospace |
| Spacing scale  | 4 / 8 / 12 / 16 / 24 / 32 / 48                                                                         |
| Shadow         | none, except the command palette and modals                                                            |

Light mode ships in v1.1. Dark is the default and the design target.

**Motion:** 120–160 ms ease-out for state changes. No entrance animations on lists. No skeleton shimmer longer than 400 ms. The agent working state is a single quiet pulsing dot, not a spinner carousel.

---

## 3. Layout

```
┌───────────┬──────────────────────────────────────────────────────┐
│           │  toolbar: search, run state, cost so far             │
│  sidebar  ├──────────────────────────────────────────────────────┤
│           │                                                      │
│  Search   │                                                      │
│  Jobs     │                                                      │
│  Profile  │                  main content                        │
│  Materials│                                                      │
│  Applied  │                                                      │
│  Settings │                                                      │
│           │                                                      │
│  ──────── │                                                      │
│  run card │                                                      │
└───────────┴──────────────────────────────────────────────────────┘
```

- **Sidebar:** 232 px fixed, collapsible to 64 px icons. Bottom holds the live run card: current stage, postings processed, tokens spent.
- **Toolbar:** 52 px. Global search, active saved search selector, run/pause.
- **Main:** single scroll container, max content width 1180 px, never edge-to-edge on wide displays.
- **Detail views** open as a right-side panel at 480 px, not as a modal, so the list stays visible for comparison.

---

## 4. Screens

### 4.1 Jobs

The core surface. A dense list, not a card grid.

```
┌────────────────────────────────────────────────────────────────────┐
│ Senior Backend Engineer          Stripe         Remote (US)   92  │
│ Payments · Posted 2d · Greenhouse                    ● verified    │
│ matched: distributed systems, Go, Postgres, 6y                     │
│ missing: payments domain                                           │
├────────────────────────────────────────────────────────────────────┤
│ Staff Software Engineer          Ramp           Remote (Canada) 87 │
│ Infrastructure · Posted 4d · Ashby        ● eligibility unverified │
├────────────────────────────────────────────────────────────────────┤
```

Row anatomy: title, company, location scope chip, score, source, age, matched signals, missing signals. A score is always accompanied by at least one matched signal — a bare number is not permitted.

Sorting: score, recency, company. Filters: source, score band, location scope, "unverified only", "already applied".

### 4.2 Job Detail

Right panel. Sections in this order, because this is the order the user needs them:

1. **Location and eligibility** — with the raw source string shown, so the user can judge the parse.
2. **Score and rationale** — matched signals as chips, missing signals as muted chips, model and timestamp.
3. **Description** — sanitised, rendered, never containing live HTML.
4. **Materials** — existing variant and cover letter, or a "Generate" action.
5. **Actions** — Open application form, Mark as applied, Archive.

### 4.3 Search Plan Builder

Two modes in one surface:

- **Describe** — a single text field. Output is a plan card, never an immediate run.
- **Build** — titles as removable tokens, location as a scope picker, sources as checkboxes, recency as a segmented control.

The plan card always shows an **estimated volume and cost** before the run button becomes enabled.

### 4.4 Tailoring Diff

```
┌─────────────────────────────┬──────────────────────────────────────┐
│ current                     │ proposed             grounded ✓      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Led the migration of a      │ Led the migration of a 40-service    │
│ payments service to Go.     │ payments platform to Go, cutting     │
│                             │ p99 latency 38%.                     │
│                             │                                      │
│                             │ ⚠ "40-service" not found in profile  │
│                             │ ✗ rejected — ungrounded              │
└─────────────────────────────┴──────────────────────────────────────┘
```

Rejected edits are **shown**, not hidden. Seeing what the model tried to invent is how the user learns to trust the tool.

### 4.5 Application Assist

Two panes, always:

- **Left:** the live form in the `WebContentsView`.
- **Right:** the mapping panel — field label, proposed value, provenance, confidence, approve toggle.

Footer is a single line: `12 fields mapped · 3 need review · Nothing has been submitted.`

That last clause is permanent, in every state.

### 4.6 Settings

Sections: Models, Data sources, Secrets, Scheduling, Appearance, Data and privacy, About.

Every secret field shows only `••••••••` plus the last four characters and a "stored in Keychain" or "stored in dev fallback" badge.

---

## 5. Components

Built on shadcn/ui conventions (Radix primitives, `class-variance-authority`, Tailwind tokens). v1 component set:

`Button` · `Input` · `Textarea` · `Select` · `Checkbox` · `Switch` · `Badge` · `Card` · `Separator` · `Dialog` · `Sheet` · `Tabs` · `Tooltip` · `Progress` (indeterminate only) · `Toast` · `Table` · `ScrollArea` · `Command`

Application-specific: `ScoreBadge` · `LocationChip` · `SourceChip` · `GroundingChip` · `FieldMapRow` · `DiffLine` · `RunCard` · `CostStrip` · `EmptyState`.

---

## 6. States

Every list and panel defines all five. This is a review checklist, not a suggestion.

| State              | Treatment                                                               |
| ------------------ | ----------------------------------------------------------------------- |
| Empty (never used) | One sentence of explanation plus the single action that resolves it     |
| Empty (no results) | Explain _why_ — which filters removed what, and how to relax them       |
| Loading            | Reserved space, no layout shift; skeleton only for the first load       |
| Partial            | Show what arrived, badge the source that failed, offer retry per source |
| Error              | What failed, what was preserved, one recovery action                    |

---

## 7. Copy Rules

- Second person, present tense: "Your resume", not "The user's resume".
- Numbers carry units and provenance: "92 · 4 matched signals", not "Great match!".
- Uncertainty is stated plainly: "Eligibility unverified — the posting says 'Remote' with no region".
- Prohibited words: _magic_, _effortless_, _supercharge_, _unlock_, _game-changing_, _AI-powered_.
- Buttons name the outcome: "Generate cover letter", not "Go".
- Nothing is called a "submission" unless the user performed the submit.

---

## 8. Accessibility

- All interactive elements keyboard reachable; visible focus ring at 2px `emerald-400` at 60% opacity.
- Contrast: body text ≥ 7:1, secondary ≥ 4.5:1, never colour alone for state.
- Score and status always carry a text label alongside the colour.
- Diff views announce as lists with add/remove semantics, not as colour-blocked divs.
- Respect `prefers-reduced-motion`: all transitions collapse to 0 ms.
- Drag interactions (if added) always have a keyboard equivalent.

---

## 9. Density

Default is **comfortable** (36 px rows). A **compact** toggle (28 px) exists for the jobs list and is persisted per user. No other screen varies density.

---

## 10. Anti-patterns

Rejected by design review:

- Infinite scroll without a total count.
- A score that cannot be expanded to its rationale.
- Auto-running a natural-language search intent.
- Modals for anything the user may want to compare against the list.
- Hiding rejected generation output.
- Progress bars for work of unknown duration — use an indeterminate state with a count of items completed instead.
- Dark patterns around scheduling that make an expensive run easy to trigger repeatedly.
