import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const userData = await mkdtemp(join(tmpdir(), 'jobai-e2e-'))

const failures = []
const checks = []

function check(name, run) {
  try {
    run()
    checks.push(name)
    console.log(`  ok  ${name}`)
  } catch (cause) {
    failures.push({ name, cause })
    console.error(`  FAIL ${name}: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

let electronApp
let rendererErrors = []

try {
  electronApp = await electron.launch({
    args: ['.'],
    cwd: appDir,
    env: { ...process.env, JOB_AI_USER_DATA: userData },
    timeout: 30_000
  })

  const window = await electronApp.firstWindow({ timeout: 30_000 })
  await window.waitForLoadState('domcontentloaded')

  window.on('console', (message) => {
    if (message.type() === 'error') rendererErrors.push(message.text())
  })

  await window.waitForFunction(
    () => typeof window.jobai === 'object' && typeof window.jobai.app?.ping === 'function',
    undefined,
    { timeout: 15_000 }
  )

  const title = await window.title()
  check('window has a title', () => assert.ok(title.length > 0, 'empty title'))
  check('renderer URL uses app://bundle', () =>
    assert.match(window.url(), /^app:\/\/bundle\/index\.html$/)
  )

  const ping = await window.evaluate(() => window.jobai.app.ping({ message: 'e2e' }))
  check('IPC round-trip from the trusted renderer', () => assert.deepEqual(ping.reply, 'pong: e2e'))

  const exposed = await window.evaluate(() => ({
    require: typeof window.require,
    process: typeof window.process,
    module: typeof window.module,
    invoke: typeof window.jobai?.invoke,
    ipcRenderer: typeof window.jobai?.ipcRenderer
  }))
  check('no Node globals in the renderer', () => {
    assert.equal(exposed.require, 'undefined')
    assert.equal(exposed.process, 'undefined')
    assert.equal(exposed.module, 'undefined')
  })
  check('no raw IPC bridge exposed', () => {
    assert.equal(exposed.invoke, 'undefined')
    assert.equal(exposed.ipcRenderer, 'undefined')
  })

  const info = await window.evaluate(() => window.jobai.app.info())
  check('database migrations reported', () =>
    assert.ok(info.migrations.length >= 6, `only ${info.migrations.length} migrations`)
  )
  check('renderer saw no console errors', () =>
    assert.deepEqual(rendererErrors, [], rendererErrors.join('\n'))
  )

  console.log(`\n${checks.length} checks passed`)
} catch (cause) {
  failures.push({ name: 'launch', cause })
  console.error(cause)
} finally {
  if (electronApp) await electronApp.close().catch(() => {})
  await rm(userData, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exitCode = 1
}
