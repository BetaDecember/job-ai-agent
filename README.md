# Job AI Agent

A local-first macOS desktop agent that discovers jobs, screens them against your profile, proposes
grounded resume and cover-letter edits, and assists with application forms — without ever submitting
an application for you.

Everything runs on your machine. Job data, profile data, generated documents, and provider keys stay
local; the only outbound traffic is to the job boards and model providers you configure.

## Status

Personal-use project, version `0.1.0`. The packaged build is an **unsigned x64 DMG**; signing and
notarisation are only required for distribution to other machines.

## Features

- **Discovery** — search Greenhouse, Lever, Ashby, Workable, and Adzuna, plus manual job capture.
- **Screening** — deterministic prefiltering and scored matches with reasons, not just a ranking.
- **Tailoring** — proposals edit existing resume blocks only. Every accepted edit is grounded in a
  verbatim source span; ungrounded edits cannot be accepted.
- **Application Assist** — maps approved fields into an embedded, sandboxed application view, fills
  only what you approve, verifies each write, and never submits, clicks consent, or solves CAPTCHA.
- **Bring your own model** — NVIDIA NIM, OpenRouter, or any OpenAI-compatible endpoint. Models are
  declared or discovered, never hardcoded, and keys live in the encrypted vault.
- **Local audit trail** — searches, matches, edits, fills, and blocked navigations are recorded in
  SQLite.

## Requirements

- macOS (the packaged DMG targets `x64`)
- Node.js `>= 22`
- pnpm `11.19.0` via Corepack (`corepack enable`)
- Xcode Command Line Tools for native modules (`better-sqlite3`, `@napi-rs/keyring`)

## Quick start

```bash
corepack enable
pnpm install
pnpm dev
```

`pnpm install` runs `electron-builder install-app-deps` so the native modules match Electron.

On first launch:

1. Open **Providers** and add NVIDIA NIM, OpenRouter, or a custom OpenAI-compatible endpoint.
2. Assign a model to each role (Scout, Screener, Copilot, Writer).
3. Fill in **Profile** and import a resume.
4. Create a **Search** with an explicit location — the app never infers one from your resume.

## Scripts

| Command                                       | Purpose                                                |
| --------------------------------------------- | ------------------------------------------------------ |
| `pnpm dev`                                    | Run the Electron app with hot reload                   |
| `pnpm build`                                  | Build every workspace package                          |
| `pnpm typecheck`                              | Type-check all packages                                |
| `pnpm lint`                                   | ESLint all packages                                    |
| `pnpm test`                                   | Unit and integration tests (296 tests)                 |
| `pnpm format` / `pnpm format:check`           | Prettier write / verify                                |
| `pnpm --filter @job-ai/desktop test:e2e`      | Electron smoke test                                    |
| `pnpm --filter @job-ai/desktop test:search`   | Search page render test                                |
| `pnpm --filter @job-ai/desktop test:profile`  | Profile page render test                               |
| `pnpm --filter @job-ai/desktop test:iframe`   | Embedded application-form fill test                    |
| `pnpm --filter @job-ai/desktop test:real-ats` | Mapping-only pass over real ATS markup                 |
| `pnpm --filter @job-ai/desktop test:perf`     | Renderer performance budgets                           |
| `pnpm --filter @job-ai/desktop test:packaged` | Launch and validate the packaged app over Chromium CDP |

## Packaging

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @job-ai/desktop dist
```

The artifact is written to `apps/desktop/release/`. Both `release/` and `out/` are ignored by git.

The build enables Electron fuses that disable `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, Node inspector
arguments, and extra `file://` privileges, and that enable cookie encryption, ASAR integrity, and
ASAR-only loading.

## Repository layout

```text
apps/desktop        Electron main, preload, renderer, and E2E harnesses
packages/core       Domain types, validation, search, screening, tailoring, resume parsing
packages/db         SQLite migrations and repositories
packages/llm        OpenAI-compatible provider client, probing, structured output
packages/connectors Job-board connectors and HTTP hardening
packages/agents     Discovery, screening, tailoring, and copilot agents
packages/ui         Shared renderer components and styles
docs/               Product, technical, schema, implementation, and hardening docs
fixtures/           Local ATS fixtures used by the fill tests
```

## Security posture

- Renderer runs with `sandbox: true`, `contextIsolation: true`, and no Node integration; the preload
  exposes a narrow, validated IPC bridge.
- Every IPC handler checks the sender frame and validates input and output contracts.
- Provider keys are stored in the encrypted vault (Keychain, with a `0600` file fallback in
  development) and never reach the renderer.
- Connectors and the provider client reject non-http(s), private hosts, credential-bearing URLs, and
  redirects; responses are capped at 8 MB.
- Application pages must be public HTTPS, and the embedded view blocks navigation, popups, downloads,
  permissions, and dialogs it did not initiate.
- Application Assist never submits. Fill targets are re-checked for label, group, tag, and input type
  immediately before writing.
- Local data is owner-only: userData `0700`, database and WAL/SHM `0600`.

The full review, evidence, and residual risks are in [`docs/07-hardening.md`](docs/07-hardening.md).

## Local data

The SQLite database lives at:

```text
~/Library/Application Support/Job AI Agent/job-ai-agent.db
```

It is not part of this repository. Back it up or delete it independently of the source tree.

## Documentation

- [Product requirements](docs/01-product-requirements.md)
- [Technical requirements](docs/02-technical-requirements.md)
- [Application flow](docs/03-app-flow.md)
- [UI/UX design brief](docs/04-ui-ux-design-brief.md)
- [Backend schema](docs/05-backend-schema.md)
- [Implementation plan](docs/06-implementation-plan.md)
- [Hardening report](docs/07-hardening.md)

## License

Private repository. All rights reserved. Not licensed for redistribution.
