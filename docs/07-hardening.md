# Hardening Report

## Job AI Agent

**Version:** 1.0
**Last Updated:** November 2026

---

## 1. Scope and Result

Phase 7 covers the security review, Electron hardening, automated end-to-end checks, performance
verification, real-ATS mapping evidence, and release packaging.

The application is hardened and passes every gate that does not require an Apple Developer ID.
The signed and notarised DMG is the only Phase 7 deliverable still blocked: this machine has no
valid code-signing identity and no `notarytool` keychain profile.

| Area                   | Result                                                           |
| ---------------------- | ---------------------------------------------------------------- |
| Security review        | Deep audit complete; all findings below fixed and test-covered   |
| E2E smoke              | 7/7 checks pass                                                  |
| Search page E2E        | 6/6 checks pass                                                  |
| Profile page E2E       | 5/5 checks pass                                                  |
| Embedded-frame E2E     | 10/10 checks pass                                                |
| Performance budgets    | 4/4 measured budgets pass (idle memory has ~12 MB headroom)      |
| Real ATS mapping       | 3/3 ATS families map; nothing filled or submitted                |
| Unit/integration gates | 296 tests pass across six packages                               |
| Dependency audit       | `pnpm audit` reports no known vulnerabilities                    |
| Packaged fuse checks   | `--inspect` refused; ASAR integrity and launch pass              |
| Provider customisation | Built-ins, presets, and static model declaration round-trip      |
| Main-process IPC       | Split from one 785-line file into seven domain modules           |
| DB repositories        | `applications` and `discovery` split into domain modules         |
| Renderer pages         | Oversized pages split into a container plus sibling components   |
| Line budget            | 500-line rule holds; two lookup-table exemptions documented      |
| Unsigned x64 DMG       | Built and launched from the mounted image; default icon          |
| Signed x64 DMG         | Blocked on Apple Developer ID certificate and notary credentials |

---

## 2. Security Review

### 2.1 Findings and fixes

| Severity | Finding                                                                                                          | Fix                                                                                                                     | Evidence                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| High     | Renderer-supplied links could reach `shell.openExternal` or trigger navigation with `javascript:`, `file:`, etc. | Added `safeHttpUrl`/`isHttpUrl` in core. Main-process navigation and external-open paths reject anything but http(s).   | `packages/core/src/domain/url.test.ts`, `index.ts`         |
| High     | IPC handlers trusted any renderer frame that could reach the bridge.                                             | Every handler now checks `event.senderFrame?.url` against `app://bundle` in production or the exact dev-server origin.  | `sender-trust.ts`, `sender-trust.test.ts`, `ipc/handle.ts` |
| Medium   | The `app://` handler decoded user paths and could be walked out of the renderer bundle with encoded traversal.   | Replaced ad-hoc resolution with `asset-resolver.ts`; rejects encoded traversal, absolute paths, and non-bundle origins. | `asset-resolver.ts`, `asset-resolver.test.ts`              |
| Medium   | Remote job/application links were rendered directly in the UI.                                                   | Renderer sanitises hrefs with `safeHttpUrl` and only renders links when a valid http(s) URL survives.                   | `jobs.tsx`, `applications.tsx`                             |
| Medium   | Application views could open windows, download files, or navigate to non-http(s) targets.                        | `WebContentsView` denies new windows, blocks downloads, restricts navigation to http(s), and uses no preload or Node.   | `application-view.ts`                                      |
| Low      | A compromised page could spoof `window.confirm`/`alert` dialogs in the main window.                              | Main window uses `safeDialogs: true`; application views use `disableDialogs: true`.                                     | `index.ts`, `application-view.ts`                          |
| Low      | Renderer errors and startup logs could leak secrets.                                                             | Review found only paths, migration counts, and renderer error text are logged; vault and LLM keys are never logged.     | `keychain.ts`, `index.ts`, `db.ts`                         |

### 2.1.1 Handler layout

`registerIpcHandlers` composes seven modules under `main/ipc/`. `handle.ts` owns the sender-trust
and contract checks, so no domain module can register a handler that skips them. `index.ts` keeps
the startup completeness check that fails if any `IPC_CHANNELS` entry has no handler.

### 2.1.2 Renderer page layout

Oversized renderer pages keep state, IPC calls, and validation in the page container, and move
presentational sections into a sibling directory. `search.tsx` follows the same pattern as
`materials/`, `applications/`, and `providers/`; the split moved markup only, so plan
compilation, saved-search writes, board validation, and Adzuna vault calls are unchanged.
`profile.tsx` was split the same way: form mapping, resume import and commit, default selection,
and the grounded-context card still read the same state and call the same IPC methods.

### 2.2 Application Assist guardrails

The application view is deliberately less capable than the main window:

- Dedicated persistent session partition `persist:jobai-applications`.
- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, no preload.
- New windows denied; non-http(s) navigation refused.
- `webContents.debugger` is the only page representation; AX capture reads every frame reported by
  `Page.getFrameTree`, including nested frames.
- Copilot may return only allowlisted `sourceKey` values. It never supplies free text.
- Consent, terms, legal attestations, CAPTCHA, sensitive identifiers, and voluntary demographic
  questions are classified `blocked` and cannot be approved.
- File and other non-standard controls are always `manual`; the app never reads or attaches local
  files.
- Fill writes only approved fields, verifies the DOM value after every write, and never clicks a
  submit, consent, or CAPTCHA control.
- Application sessions, approvals, fills, and blocked navigations are written to the audit trail.
- `Mark as applied` is manual tracking only; it never claims the app submitted an application.

### 2.3 Deep security audit (November 2026)

A second, line-by-line pass covered the Electron main process, preload bridge, renderer, connectors,
LLM client, SQL repositories, vault, resume import/export, and the packaged artifact. The findings
below were fixed without changing handler or query behaviour.

| Area                       | Severity | Finding                                                                                                                                              | Fix                                                                                                                                                                                                                                                                                                  | Evidence                                                                                           |
| -------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Connector SSRF             | High     | Job-board responses and provider calls followed redirects and could fetch loopback, LAN, link-local, or credential-bearing URLs.                     | `HttpClient` and the provider client refuse non-http(s), plain http (except a loopback fixture in an unpackaged build), private hosts, and embedded credentials; both use `redirect: 'error'`. The literal check also covers IPv4-mapped, 6to4 and NAT64 IPv6 forms.                                 | `packages/core/src/domain/url.ts`, `packages/connectors/src/http.ts`, `packages/llm/src/openai.ts` |
| External opens             | High     | `safeHttpUrl` still allowed `http://127.0.0.1`, LAN addresses, and `user:pass@` URLs to reach `shell.openExternal`; server redirects were not gated. | Added `safeExternalUrl`; the main window now gates `will-navigate`, `will-redirect`, `setWindowOpenHandler`, and `will-attach-webview`, with `webviewTag: false`.                                                                                                                                    | `apps/desktop/src/main/index.ts`, `packages/core/src/domain/url.test.ts`                           |
| Application Assist SSRF    | High     | A posting is untrusted data and could point the embedded application view at localhost, a router, a metadata endpoint, or a plain-http site.         | Application URLs must be public https; loopback http is allowed only when `!app.isPackaged` for fixtures. Navigation, redirects, popups, downloads, webviews, and non-finite bounds are refused.                                                                                                     | `application-policy.ts`, `application-view.ts`, `application-policy.test.ts`                       |
| Credential leakage         | High     | Adzuna sends `app_id` and `app_key` in the query string; HTTP failures are persisted in search warnings and could expose both.                       | All connector error messages pass through `redactUrl`, which replaces secret query values; error excerpts are capped at 2 KB.                                                                                                                                                                        | `packages/connectors/src/http.ts`, `http.test.ts`                                                  |
| Header injection           | Medium   | A custom provider could set an auth header name containing CR/LF or a forbidden transport header.                                                    | Header names must match `^[A-Za-z][A-Za-z0-9-]*$`; `Host`, `Cookie`, `Content-Length`, and hop-by-hop headers are refused in both the schema and the request builder. `modelsPath` also rejects `..`.                                                                                                | `packages/core/src/domain/provider.ts`, `packages/llm/src/openai.ts`, `openai.test.ts`             |
| Response memory exhaustion | Medium   | Remote boards and model providers could return an unbounded body; error pages were read in full.                                                     | Both clients buffer successful bodies behind an 8 MB streaming cap and read at most 2 KB of an error body. The provider response drops stale `content-encoding`/`content-length` headers after buffering.                                                                                            | `http.ts`, `openai.ts`, `http.test.ts`                                                             |
| Local data permissions     | Medium   | The default `022` umask left the database and userData readable by other local accounts; the vault temp file name was predictable.                   | Main sets `process.umask(0o077)`; userData, resumes, and the vault directory are `0700`; the database and its `-wal`/`-shm` files are `0600`; resume copies use `0600` plus `wx`; the vault temp key uses a random suffix, `wx`, and cleanup. The existing live database was also changed to `0600`. | `index.ts`, `db.ts`, `resume.ts`, `vault.ts`, `packaged.mjs`                                       |
| Packaged dev overrides     | High     | `ELECTRON_RENDERER_URL`, `JOB_AI_USER_DATA`, and `JOB_AI_PICK_FILE` could redirect a packaged app to a malicious local server or arbitrary file.     | Every override is gated on `!app.isPackaged`; packaged IPC trust ignores the dev origin; packaged devtools are disabled; the production CSP is `style-src 'self'` with `script-src 'self'`.                                                                                                          | `index.ts`, `ipc/handle.ts`, `security.ts`, `packaged.mjs`                                         |
| Resume import TOCTOU       | Medium   | A file previewed in the dialog could be swapped before commit; oversized PDFs/DOCX files could exhaust the main process.                             | Preview records a SHA-256; commit re-stats, re-reads, and re-hashes before writing. Imports cap at 20 MB, 50 PDF pages, and 2,000,000 extracted characters. Copies are written `0600` with `wx`.                                                                                                     | `apps/desktop/src/main/resume.ts`                                                                  |
| Fill-time control drift    | High     | A backend node id could resolve to a different field after a re-render, so an approved value could be written into the wrong question.               | Fill targets carry the label and group label observed at mapping time. Before writing, the page re-checks the label source priority, group label, tag, and input type; any drift produces a failure instead of a write.                                                                              | `application-ax.ts`, `e2e/iframe.mjs`                                                              |
| Electron fuses             | Medium   | A packaged Electron app accepted `--inspect`, `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, unencrypted cookies, and app code outside the ASAR.            | Enabled `runAsNode: false`, `enableCookieEncryption: true`, `enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`, `enableEmbeddedAsarIntegrityValidation: true`, `onlyLoadAppFromAsar: true`, and `grantFileProtocolExtraPrivileges: false`.                        | `apps/desktop/package.json`, `packaged.mjs`                                                        |
| Supply chain               | Medium   | `minimatch@9.0.9` carried a published ReDoS advisory through build tooling.                                                                          | Added a workspace override to `minimatch@11.0.1`; `pnpm audit` is now clean for production and development trees.                                                                                                                                                                                    | `pnpm-workspace.yaml`, `pnpm audit`                                                                |

Verified non-findings:

- SQL repositories use prepared statements. The only interpolated SQL fragments are constant
  `SELECT` lists and a `WHERE` clause assembled from constant strings; all values are bound.
- The renderer contains no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function` sites.
- Secrets never cross the bridge: `providers:list` exposes only `hasCredential`; decrypted values are
  read inside the main process for a provider request.
- The `app://` handler decodes the request path before a `normalize`/prefix containment check, rejects
  NUL bytes and non-bundle origins, and serves every response with `nosniff` and the production CSP.
- Export writes only through a user-chosen `showSaveDialog` path and inherits the process umask.

---

## 3. Automated Verification

### 3.1 Quality gates

```
pnpm lint
pnpm typecheck
pnpm exec turbo run test --force
pnpm build
```

All four pass. Test totals after the deep security audit:

| Package              |   Tests |
| -------------------- | ------: |
| `@job-ai/core`       |     111 |
| `@job-ai/db`         |      64 |
| `@job-ai/desktop`    |      42 |
| `@job-ai/agents`     |      28 |
| `@job-ai/connectors` |      22 |
| `@job-ai/llm`        |      29 |
| **Total**            | **296** |

The audit added coverage for private/loopback URL rejection, credential redaction, response caps,
provider header validation, application URL policy, bounds clamping, and the vault temp-file path.

The desktop suite now includes `application-cdp.test.ts`, covering nested frame-id collection,
partial frame-read failure, and the top-level AX fallback.

### 3.2 Playwright smoke test

`node apps/desktop/e2e/smoke.mjs` launches the built app with `playwright-core` `_electron` and
verifies:

1. The window has a title.
2. The renderer URL is `app://bundle`.
3. A typed IPC round-trip succeeds from the trusted renderer.
4. `window.require`, `process`, and other Node globals are absent.
5. No generic `window.jobai.invoke` bridge is exposed.
6. Six database migrations are reported.
7. The renderer produced no console errors.

### 3.3 Embedded-frame validation

`node apps/desktop/e2e/iframe.mjs` serves a local fixture and verifies top-level, embedded, and
nested forms in one session:

- 7 controls mapped.
- 3/3 approved fields filled with DOM values verified in the embedded and nested frames.
- Nothing was submitted.
- An iframe that cannot be read produces one warning only when no fields were found elsewhere.

### 3.4 Performance results

Measured on the Intel macOS host with the production build (`node apps/desktop/e2e/perf.mjs`):

| Measurement              |    Actual | Budget    | Result |
| ------------------------ | --------: | --------- | ------ |
| Cold start to window     |   1177 ms | < 2500 ms | Pass   |
| Fresh database migration |     16 ms | < 300 ms  | Pass   |
| Renderer JS gzip         | 207,174 B | < 400 KB  | Pass   |
| Renderer CSS gzip        |   6,892 B | —         | —      |
| Idle memory              |  338.2 MB | < 350 MB  | Pass   |

Process breakdown: Browser 152.4 MB, GPU 60.6 MB, Utility 28.6 MB, Tab 96.5 MB. The database is
364,544 B with six migrations. Idle memory is the tightest budget, with roughly 12 MB of headroom.

### 3.5 Packaged DMG validation

An unsigned x64 DMG was produced for local desktop use:

```
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @job-ai/desktop dist
```

`hdiutil verify` confirms the image checksum. The `.app` was then launched directly with an isolated
`CFFIXED_USER_HOME`, using `node apps/desktop/e2e/packaged.mjs`. Because the shipped
`enableNodeCliInspectArguments` fuse disables `--inspect`, the test connects over Chromium DevTools
instead of Playwright's Electron driver. The same run deliberately passes `--inspect=0` and asserts
that no debugger endpoint is announced, so the fuse is proven rather than assumed. The packaged app
reported:

- `app://bundle/index.html` as the renderer URL.
- Six migrations and a database created under the isolated home directory.
- Database mode `0600` and userData mode `0700`.
- A working IPC round-trip (`pong: packaged`).
- The custom-provider form and preset list rendered in the packaged UI.
- A static provider saving, declaring two model ids, binding one to the Scout role, removing one,
  and cascading both models and assignments on provider deletion.
- No Node globals, no raw `invoke` bridge, and no renderer console errors.
- `--inspect=0` ignored by the `enableNodeCliInspectArguments` fuse.
- `keychainMode: dev-fallback` in the isolated profile, proving the file-vault fallback keeps the
  app usable when Keychain is unavailable.

This artifact is for personal use only: it is unsigned, unnotarised, and still uses the default
Electron icon. It has not been tested against Gatekeeper on a clean machine.

---

## 4. Real-ATS Mapping Evidence

`node apps/desktop/e2e/real-ats.mjs` opens live postings in the real application view, captures the
AX tree, and runs mapping only. No field was approved, filled, or submitted on a third-party page.

| ATS        | Employer                  | Controls | Proposed | Manual | Blocked |
| ---------- | ------------------------- | -------: | -------: | -----: | ------: |
| Greenhouse | Fanatics Betting & Gaming |       22 |        5 |     13 |       4 |
| Lever      | MoonPay                   |       26 |        3 |     23 |       0 |
| Ashby      | Dyna Robotics             |       40 |        2 |      2 |      36 |

- Greenhouse blocked Gender, Hispanic/Latino, Veteran Status, and the age-eligibility question.
- Lever's radio options are experience/referral questions, not demographics, so they stay manual
  rather than being blocked.
- Ashby's voluntary demographic questions initially appeared as manual because the AX group node
  had an empty name and the `fieldset` had no `legend` or `aria-label`. The DOM fallback now reads
  the first control-free child heading (for example “What is your current age?”), so all 36
  demographic options are blocked. Only the two file inputs remain manual.
- No CAPTCHA was exposed on any of the three pages.
- Results are stored in `apps/desktop/e2e/real-ats-results.json`, including the measured timestamp.

---

## 5. Residual Risks

| Risk                                   | Status / mitigation                                                                                                                                                                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code signing and notarisation          | **Blocked.** `security find-identity` reports 0 valid identities; no `notarytool` profile exists.                                                                                                                                                                    |
| Keychain entitlement in a signed build | Entitlement is configured, but the master key surviving an update can only be proven in a signed build.                                                                                                                                                              |
| Packaging polish                       | Unsigned DMG exists (`Job AI Agent-0.1.0-x64.dmg`); custom icon and signed artifact remain.                                                                                                                                                                          |
| Idle memory headroom                   | 338.2 MB against a 350 MB budget. Any new renderer dependency should be measured before merge.                                                                                                                                                                       |
| Cross-origin/OOPIF frames              | Frame traversal and nested same-origin frames are tested. A cross-origin OOPIF has not been separately exercised.                                                                                                                                                    |
| Prompt injection                       | Job descriptions, resumes, and application pages are untrusted. Output is schema-validated, mapping uses allowlisted source keys, and edits require approval plus verbatim grounding. A malicious page can still influence suggestions, so review remains mandatory. |
| DNS rebinding                          | URL checks are literal-host checks. A public hostname that resolves to a private address is not blocked at DNS time. Remote responses are untrusted and the application view is sandboxed, but an egress allowlist or proxy would close this fully.                  |
| Resume parser exposure                 | PDF and DOCX parsing runs in the main process on user-chosen files, capped at 20 MB, 50 pages, and 2,000,000 characters. A parser memory-safety bug remains possible; keep `pdfjs-dist` and `mammoth` current and consider a utility-process sandbox.                |
| Application session data               | The persistent `persist:jobai-applications` partition retains ATS cookies and storage between sessions. The view is sandboxed, but a shared-machine user should clear that partition after signing in to ATS accounts.                                               |
| Debugging switches                     | A local user who can launch the packaged app can pass Chromium's `--remote-debugging-port`. This requires the same OS account and is standard Electron behaviour; the shipped fuses still block Node inspector, `ELECTRON_RUN_AS_NODE`, and `NODE_OPTIONS`.          |
| Real Copilot mapping                   | No provider key stored and no Copilot role assigned; real-ATS validation used local rules.                                                                                                                                                                           |
| Live third-party fill                  | Real ATS runs are mapping-only. Fill is proven against local fixtures that assert no submission.                                                                                                                                                                     |
| Dynamic ATS markup                     | Labels, groups, and input types can change between visits. Fill re-checks all three and verifies the DOM value after writing.                                                                                                                                        |
| Updater                                | `electron-updater` is intentionally not shipped; there is no update channel or background updater.                                                                                                                                                                   |
| Chromium security patches              | Tied to the Electron 45 release line; upgrade Electron to receive upstream fixes.                                                                                                                                                                                    |

---

## 6. Packaging Status

`apps/desktop/package.json` contains the `electron-builder` configuration:

- macOS `dmg`, `x64` only.
- Hardened runtime enabled.
- Electron fuses disable `runAsNode`, `NODE_OPTIONS`, inspect arguments, and extra `file://`
  privileges; they enable cookie encryption, embedded ASAR integrity, and ASAR-only loading.
- `build/entitlements.mac.plist` includes JIT, unsigned executable memory, library validation
  disabled for native modules, and the keychain access group.
- `better-sqlite3` and `@napi-rs/keyring` are unpacked from ASAR.

The command for a local, unsigned build is:

```
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @job-ai/desktop dist
```

This produced `apps/desktop/release/Job AI Agent-0.1.0-x64.dmg` (163 MB, SHA-256
`f90234f3fafd1f52430c96347097c7e35e619ff4f5c45594cc6d8c0022317740`) and passed the packaged
launch test in section 3.5. For personal use, open the DMG and drag the app to Applications.

A distributable, warning-free DMG cannot be produced on this machine until the following exist:

1. A Developer ID Application certificate in the login keychain.
2. A `notarytool` keychain profile with Apple credentials.
3. Signing and notarisation settings wired into the `electron-builder` `mac` block.

Once those exist, the release check is: install the signed DMG on a clean Intel Mac, launch it,
confirm the keychain-backed vault opens, restart, and confirm the stored provider key still works.

---

## 7. Reproducing the Evidence

```bash
pnpm lint
pnpm typecheck
pnpm exec turbo run test --force
pnpm build
pnpm audit

node apps/desktop/e2e/smoke.mjs
node apps/desktop/e2e/search.mjs
node apps/desktop/e2e/profile.mjs
node apps/desktop/e2e/iframe.mjs
node apps/desktop/e2e/perf.mjs
node apps/desktop/e2e/real-ats.mjs

CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @job-ai/desktop dist
node apps/desktop/e2e/packaged.mjs
```

The E2E scripts launch Electron from `apps/desktop` with an isolated `JOB_AI_USER_DATA` directory
and clean it up afterwards. They do not touch the live user database. The packaged script uses
Chromium DevTools instead of Playwright's Electron driver, because the shipped inspect-arguments
fuse correctly blocks `--inspect`; it also asserts that the fuse refused the flag.
