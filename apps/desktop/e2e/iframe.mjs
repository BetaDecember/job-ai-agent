import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { _electron as electron } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const repoRoot = resolve(appDir, '..', '..')
const fixtures = join(repoRoot, 'fixtures', 'ats')

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolvePort(address.port))
    })
  })
}

async function waitForServer(url) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // not listening yet
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100))
  }
  throw new Error(`Fixture server did not start at ${url}`)
}

const port = await freePort()
const origin = `http://127.0.0.1:${port}`
const userData = await mkdtemp(join(tmpdir(), 'jobai-iframe-'))
const server = spawn(
  'python3',
  ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', fixtures],
  { stdio: 'ignore' }
)

let app
let failures = 0
try {
  await waitForServer(`${origin}/iframe.html`)

  app = await electron.launch({
    args: ['.'],
    cwd: appDir,
    env: { ...process.env, JOB_AI_USER_DATA: userData },
    timeout: 30_000
  })
  const window = await app.firstWindow({ timeout: 30_000 })
  await window.waitForFunction(
    () => typeof window.jobai === 'object' && typeof window.jobai.app?.ping === 'function',
    undefined,
    { timeout: 15_000 }
  )

  await window.evaluate(() =>
    window.jobai.profile.save({
      fullName: 'E2E Candidate',
      email: 'e2e@example.com',
      phone: '+1 555 0100',
      headline: null,
      summary: null,
      city: null,
      countryCode: null,
      links: [],
      workPreferences: {
        remoteOnly: true,
        timezone: null,
        seniority: 'any',
        mustHaveSkills: []
      }
    })
  )

  const jobId = crypto.randomUUID()
  const now = new Date().toISOString()
  const db = new Database(join(userData, 'job-ai-agent.db'))
  db.pragma('busy_timeout = 5000')
  db.prepare(
    `INSERT INTO jobs
       (id, source, source_job_id, title, company, company_slug, url, apply_url,
        description_text, employment_type, fetched_at, content_hash)
     VALUES (?, 'greenhouse', ?, ?, ?, ?, ?, ?, ?, 'unspecified', ?, ?)`
  ).run(
    jobId,
    'e2e-iframe-1',
    'Senior Backend Engineer',
    'Contoso',
    'contoso',
    `${origin}/iframe.html`,
    `${origin}/iframe.html`,
    'Embedded application fixture.',
    now,
    'e2e-iframe'
  )
  db.close()

  const opened = await window.evaluate((id) => window.jobai.applications.open({ jobId: id }), jobId)
  const mapped = await window.evaluate(
    (sessionId) => window.jobai.applications.map({ sessionId }),
    opened.session.id
  )

  const labels = mapped.fields.map((field) => field.label)
  const expected = [
    'How did you hear about us?',
    'Full name',
    'Email',
    'Phone',
    'Work authorisation',
    'Resume',
    'Portfolio or GitHub URL'
  ]
  for (const label of expected) {
    try {
      assert.ok(
        labels.some((actual) => actual.includes(label)),
        `missing "${label}" in ${JSON.stringify(labels)}`
      )
      console.log(`  ok  mapped ${label}`)
    } catch (cause) {
      failures += 1
      console.error(`  FAIL ${cause.message}`)
    }
  }

  let current = mapped
  const proposed = mapped.fields.filter(
    (field) => field.state === 'proposed' && field.proposedValue !== null
  )
  for (const field of proposed) {
    current = await window.evaluate(
      ({ sessionId, fieldId }) =>
        window.jobai.applications.decide({ sessionId, fieldId, decision: 'approve' }),
      { sessionId: opened.session.id, fieldId: field.id }
    )
  }

  assert.ok(proposed.length >= 3, `only ${proposed.length} fields were proposed`)
  const filledView = await window.evaluate(
    (sessionId) => window.jobai.applications.fill({ sessionId }),
    opened.session.id
  )
  const filled = filledView.fields.filter((field) => field.state === 'filled')
  const failed = filledView.fields.filter((field) => field.state === 'failed')
  assert.equal(filled.length, proposed.length, `${filled.length}/${proposed.length} fields filled`)
  assert.equal(failed.length, 0, `${failed.length} fields failed: ${JSON.stringify(failed)}`)
  console.log(`  ok  filled ${filled.length}/${proposed.length} approved fields`)

  const dom = await app.evaluate(async (_electron, target) => {
    const view = _electron.webContents
      .getAllWebContents()
      .find((contents) => contents.getURL() === target)
    if (!view) return null
    return view.executeJavaScript(`(() => {
      const inner = document.querySelector('iframe')
      const nested = inner && inner.contentDocument && inner.contentDocument.querySelector('iframe')
      return {
        submitted: window.__submitted === true,
        referral: document.querySelector('#referral')?.value ?? null,
        fullName: inner?.contentDocument?.querySelector('[name="full_name"]')?.value ?? null,
        email: inner?.contentDocument?.querySelector('[name="email"]')?.value ?? null,
        portfolio: nested?.contentDocument?.querySelector('[name="portfolio_url"]')?.value ?? null
      }
    })()`)
  }, `${origin}/iframe.html`)

  assert.ok(dom, 'application web contents not found')
  assert.equal(dom.submitted, false, 'the fixture form was submitted')
  assert.equal(dom.fullName, 'E2E Candidate')
  assert.equal(dom.email, 'e2e@example.com')
  assert.equal(dom.portfolio, '', 'portfolio should stay untouched without an answer')
  console.log('  ok  DOM values verified in the embedded and nested frames')
  console.log('  ok  nothing was submitted')
} catch (cause) {
  failures += 1
  console.error(cause)
} finally {
  if (app) await app.close().catch(() => {})
  server.kill('SIGTERM')
  await rm(userData, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\niframe validation passed')
}
