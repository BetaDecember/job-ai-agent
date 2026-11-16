# Technical Requirements

## Job AI Agent

**Version:** 1.0
**Last Updated:** October 2026

---

## 1. Platform and Runtime

| Item            | Decision                                                                       |
| --------------- | ------------------------------------------------------------------------------ |
| OS              | macOS 12+ (Monterey or later)                                                  |
| Architecture    | `x64` (primary), `arm64` deferred to post-v1                                   |
| Shell           | Electron 45.0.0                                                                |
| Bundler         | electron-vite 6.0.0 on Vite 7.3.x                                              |
| Node            | 24.x (bundled with Electron 45)                                                |
| UI              | React 19.3 + Tailwind CSS 4.3 + shadcn/ui conventions                          |
| Language        | TypeScript 5.9.3, `strict`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess` |
| Package manager | pnpm 11.19.0 with workspaces                                                   |
| Task runner     | Turborepo 2.11                                                                 |
| Storage         | SQLite via `better-sqlite3` 13, WAL mode                                       |
| Tests           | Vitest 4                                                                       |

**TypeScript is pinned to 5.9.3** because `typescript-eslint` 8.x declares `typescript >=4.8.4 <6.1.0`. TypeScript 7 (the native port) is excluded until the lint toolchain supports it.

**Vite is pinned to 7.3.x.** Vite 8 requires `@vitejs/plugin-react` 6, which pulls the rolldown/oxc transform chain. electron-vite 6 supports Vite 6, 7 and 8; 7 is the stable intersection.

---

## 2. Repository Layout

```
job-ai-agent/
├── apps/
│   └── desktop/                 Electron application
│       ├── src/main/            main process: window, IPC, DB lifecycle
│       ├── src/preload/         enumerated contextBridge surface
│       ├── src/renderer/        React application
│       └── release/             packaging output
├── packages/
│   ├── core/                    domain types, Zod schemas, IPC contract, pure logic
│   ├── db/                      SQLite connection, migrations, repositories
│   ├── llm/                     provider registry, capability probe, agent runtime
│   ├── connectors/              job-source adapters, scrape ladder
│   ├── agents/                  Scout, Analyst, Tailor, Writer, Copilot
│   └── ui/                      shared presentational components
├── docs/                        01–06
├── turbo.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

**Dependency direction is enforced:** `core` depends on nothing internal. `db`, `llm`, `connectors`, `agents` may depend on `core`. `ui` is presentational only. `apps/desktop` is the only composition root.

---

## 3. Process Model

| Process  | Responsibility                                                        | Must not                                             |
| -------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| Main     | Window lifecycle, SQLite, secrets, connectors, LLM calls, file system | Render untrusted HTML                                |
| Preload  | Translate typed calls into `ipcRenderer.invoke`                       | Contain logic, hold secrets, validate business rules |
| Renderer | Presentation and user intent                                          | Access Node, network, or the database directly       |

The renderer is fully sandboxed. Any web content from a job posting or an application form loads inside a `WebContentsView` in a **separate session partition** with **no preload script** and no Node integration.

---

## 4. Security Requirements

### 4.1 Renderer hardening

```
contextIsolation: true
nodeIntegration: false
sandbox: true
webSecurity: true
```

- `contextBridge` exposes an **enumerated** API. There is no generic `invoke(channel, payload)` escape hatch.
- The exposed surface is frozen and typed.
- A content security policy is set on every renderer load; `unsafe-eval` is never permitted.

### 4.2 IPC contract

- Every channel is declared once in `packages/core/src/ipc/contract.ts` as a Zod input schema and a Zod output schema.
- The main process validates input **and** output. A malformed payload is rejected before touching any service.
- Channel names are namespaced `domain:action` (`settings:get`, `app:info`).
- Handlers are registered through a single typed helper so an unvalidated handler cannot be added by accident.

### 4.3 Secrets at rest

- A 32-byte master key is generated once and stored in the macOS Data Protection Keychain via `@napi-rs/keyring`.
- Each secret is encrypted with **AES-256-GCM** using a fresh random 12-byte IV and a stored auth tag.
- `safeStorage` is rejected: it is AES-128-CBC with a fixed IV.
- Keychain access requires a code-signed build. Development uses an explicitly-labelled fallback vault; the UI must show when the fallback is active.
- Secrets are never logged, never returned to the renderer in plaintext, and never placed in an error message.

### 4.4 Untrusted content

- Job descriptions, cover letters and application answers are treated as hostile input.
- Retrieved content enters only user-role messages; never a system prompt.
- The agent tool surface is a closed enumeration. No tool takes a URL and returns arbitrary content, and no tool evaluates code.
- Model output is schema-validated before it is used for anything.

---

## 5. Data Requirements

- Single SQLite file in `app.getPath('userData')`, WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`.
- One writer: the main process. The renderer never opens the database.
- All schema changes go through numbered, forward-only migrations tracked in `schema_migrations`.
- Every migration runs in a transaction; a failed migration rolls back and the app refuses to start rather than running on a half-applied schema.
- Job descriptions are cached permanently after first enrichment — each posting is fetched once in its lifetime.
- `llm_calls` records every model invocation for the cost ledger.

---

## 6. Networking

| Requirement        | Detail                                                                             |
| ------------------ | ---------------------------------------------------------------------------------- |
| Outbound allowlist | Requests originate only from a declared connector or the configured model provider |
| Timeouts           | Every request has an explicit timeout; no unbounded `fetch`                        |
| Retries            | Exponential backoff with jitter on 429 and 5xx only; never on 4xx                  |
| Rate limiting      | Per-domain limiter, minimum interval, concurrency cap of 2                         |
| Redirects          | Not followed to a different registrable domain                                     |
| User agent         | Identifies the application; never spoofs a browser for board APIs                  |
| Proxy              | Optional, user-configured; used by the scrape ladder tiers                         |

---

## 7. Model Access (BYOM)

- Providers are declared as data, not code branches: the built-in `nvidia-nim` and `openrouter` endpoints, plus any custom OpenAI-compatible endpoint the user adds.
- A custom provider stores its endpoint, auth style (`none`, `bearer`, or a named header), models path, and discovery mode. Presets fill common endpoints; they never supply model ids.
- The model catalog is **discovered at runtime** from the provider's `/models` endpoint and cached with a TTL. No model list is hardcoded.
- Static providers, or any endpoint without `/models`, use explicit model declarations. Declared ids survive later discovery refreshes and can be bound to any agent role.
- NIM's `/v1/models` returns no pricing and no capability metadata, so capabilities are **probed** per model with a 1-token request and cached.
- OpenRouter's `/api/v1/models` returns pricing, context length and `supported_parameters`, so capability is read rather than probed, with `require_parameters: true` on requests.
- Structured output uses a three-step ladder: native `json_schema`, then forced tool call, then text-plus-repair. The ladder position is stored per model.
- Transport is the AI SDK (`ai` 7) with `@ai-sdk/openai-compatible`. Note: `generateObject` does not exist in v7 — use `generateText({ output: Output.object(...) })`.

---

## 8. Performance Budgets

| Operation                        | Budget           |
| -------------------------------- | ---------------- |
| Cold start to interactive window | < 2.5 s          |
| Migration of a fresh database    | < 300 ms         |
| Search run, 5 sources × 3 titles | < 90 s           |
| Screening 100 postings           | < 45 s           |
| Resume parse (10-page PDF)       | < 3 s            |
| Renderer bundle (gzipped)        | < 400 KB initial |
| Idle memory                      | < 350 MB         |

---

## 9. Quality Gates

A change is not mergeable unless all of the following pass:

```
pnpm lint
pnpm typecheck
pnpm test
```

- Connector tests run entirely against recorded fixtures. No live network in CI.
- Pure logic in `core` must have direct unit coverage.
- Every new IPC channel requires a contract entry and a round-trip test.
- No file in `packages/*/src` or `apps/desktop/src` exceeds 500 lines unless it appears in the
  exemption table below. Exemptions are limited to files whose length is dominated by literal
  lookup data; logic and UI files are always split.

| Exempt file                            | Lines | Why it stays whole                                                                                                                                                                                    |
| -------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/resume/segment.ts`  | 575   | Resume segmentation is driven by one set of heading, bullet, contact, and city/country tables. Moving the tables away from the parser that indexes them would hide which literal drives which branch. |
| `packages/core/src/domain/location.ts` | 525   | Country names, continent membership, region aliases, and remote/hybrid tokens are literal data with a single consumer. The tables and the parsing order are reviewed and changed together.            |

---

## 10. Packaging

- `electron-builder` 26 targeting `dmg`, `arch: ["x64"]`.
- Apple Developer ID signing plus notarisation.
- `keychain-access-groups` entitlement so the master key survives updates.
- `better-sqlite3` is a native dependency: `electron-builder install-app-deps` runs in `postinstall`.
- Optional auto-update via `electron-updater`, ships disabled until signing is stable.

---

## 11. Known Constraints

- **Disk:** the development machine has ~19 GiB free. The app adds roughly 1.5–2 GB of `node_modules` plus the Electron binary. This is a standing reason to avoid adding a second language runtime.
- **Xcode:** only Command Line Tools are installed; `xcodebuild` is unavailable. This is sufficient for Electron and `better-sqlite3`, but not for any future native Xcode project.
- **No `gh` CLI and a low unauthenticated GitHub API quota** on the development machine — irrelevant to the app, but it constrains research workflows.
