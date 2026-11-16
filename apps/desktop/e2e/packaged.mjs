import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

/**
 * Packaged validation uses Chromium DevTools rather than Playwright's Electron
 * driver. The shipped build enables the `enableNodeCliInspectArguments`
 * Electron fuse, so `--inspect` is ignored by design and Playwright cannot
 * attach to the Node process. Verifying through CDP exercises the same
 * renderer while proving that debugger fuse is active.
 */
const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const appPath = resolve(process.argv[2] ?? join(appDir, 'release', 'mac', 'Job AI Agent.app'))
const executable = join(appPath, 'Contents', 'MacOS', 'Job AI Agent')
const sandbox = await mkdtemp(join(tmpdir(), 'jobai-packaged-'))
const home = join(sandbox, 'home')
await mkdir(home, { recursive: true })

const {
  JOB_AI_USER_DATA: _ignoredUserData,
  ELECTRON_RENDERER_URL: _ignoredRendererUrl,
  ...cleanEnv
} = process.env
let child = null
let browser = null
let stderr = ''

function startApp() {
  return new Promise((resolveLaunch, rejectLaunch) => {
    child = spawn(
      executable,
      [
        // Remote debugging is opt-in for this test only; the app never passes
        // it itself. `--inspect=0` is deliberately present to verify the fuse
        // that disables Node inspector arguments.
        '--inspect=0',
        '--remote-debugging-port=0',
        '--user-data-dir',
        join(home, 'chromium')
      ],
      { env: { ...cleanEnv, HOME: home, CFFIXED_USER_HOME: home } }
    )

    const timer = setTimeout(
      () => rejectLaunch(new Error(`no DevTools endpoint was announced: ${stderr.slice(-2000)}`)),
      60_000
    )

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) {
        clearTimeout(timer)
        resolveLaunch(match[1])
      }
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      rejectLaunch(new Error(`packaged app exited with ${code}: ${stderr.slice(-2000)}`))
    })
  })
}

async function firstPage() {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const pages = browser.contexts().flatMap((context) => context.pages())
    if (pages[0]) return pages[0]
    await new Promise((resolveWait) => setTimeout(resolveWait, 100))
  }
  throw new Error('the packaged renderer never produced a page')
}

try {
  const endpoint = await startApp()
  browser = await chromium.connectOverCDP(endpoint)
  const page = await firstPage()

  const errors = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.waitForFunction(() => Boolean(window.jobai?.app?.info), null, { timeout: 30_000 })

  const info = await page.evaluate(() => window.jobai.app.info())
  const ping = await page.evaluate(() => window.jobai.app.ping({ message: 'packaged' }))
  const nodeGlobals = await page.evaluate(
    () => typeof window.require !== 'undefined' || typeof window.process !== 'undefined'
  )
  const rawBridge = await page.evaluate(() => typeof window.jobai?.invoke !== 'undefined')
  const url = page.url()
  const title = await page.title()

  await page.getByRole('button', { name: 'Add custom provider' }).click()
  await page.getByText('Start from a preset').waitFor({ timeout: 20_000 })

  const custom = await page.evaluate(() =>
    window.jobai.providers.save({
      id: 'e2e-static',
      label: 'E2E Static',
      baseUrl: 'http://127.0.0.1:9999/v1',
      authStyle: 'none',
      headerName: null,
      modelsPath: '/models',
      discovery: 'static'
    })
  )
  const declared = await page.evaluate(() =>
    window.jobai.models.declare({
      providerId: 'e2e-static',
      modelIds: ['model-a', 'model-b', 'model-a']
    })
  )
  const listed = await page.evaluate(() => window.jobai.models.list({ providerId: 'e2e-static' }))
  const assignment = await page.evaluate(() =>
    window.jobai.assignments.set({
      role: 'scout',
      providerId: 'e2e-static',
      modelId: 'model-a'
    })
  )
  const removed = await page.evaluate(() =>
    window.jobai.models.remove({ providerId: 'e2e-static', modelId: 'model-b' })
  )
  const afterRemove = await page.evaluate(() =>
    window.jobai.models.list({ providerId: 'e2e-static' })
  )
  await page.evaluate(() => window.jobai.providers.remove({ id: 'e2e-static' }))
  const afterDelete = await page.evaluate(() =>
    window.jobai.models.list({ providerId: 'e2e-static' })
  )
  const afterAssignments = await page.evaluate(() => window.jobai.assignments.list())

  assert.ok(title.trim().length > 0, 'the window has a title')
  assert.ok(url.startsWith('app://bundle'), `renderer URL is ${url}`)
  assert.equal(ping.reply, 'pong: packaged', 'IPC ping round-trips')
  assert.equal(nodeGlobals, false, 'no Node globals in the renderer')
  assert.equal(rawBridge, false, 'no raw invoke bridge')
  assert.equal(info.platform, 'darwin', 'runs on macOS')
  assert.equal(info.arch, 'x64', 'runs the x64 build')
  assert.ok(info.migrations.length >= 6, `migrations reported: ${info.migrations.length}`)
  assert.ok(info.databaseBytes > 0, 'database was created')
  assert.ok(
    info.databasePath.startsWith(home),
    `packaged app is isolated (database at ${info.databasePath})`
  )
  if (process.platform !== 'win32') {
    const dbMode = (await stat(info.databasePath)).mode & 0o777
    const userDataMode = (await stat(dirname(info.databasePath))).mode & 0o777
    assert.equal(dbMode, 0o600, `database permissions are ${dbMode.toString(8)}`)
    assert.equal(userDataMode, 0o700, `userData permissions are ${userDataMode.toString(8)}`)
  }
  // The fuse must make Electron ignore the --inspect argument we passed above.
  assert.equal(
    /Debugger listening on ws:\/\//.test(stderr),
    false,
    'Node inspector arguments are disabled by the shipped fuse'
  )
  assert.equal(custom.kind, 'custom', 'custom provider saved')
  assert.equal(declared.declared, 2, 'duplicate model ids are collapsed')
  assert.equal(listed.models.length, 2, 'declared models are listed')
  assert.ok(
    listed.models.every((model) => model.source === 'declared'),
    'declared models keep their source'
  )
  assert.equal(assignment.modelId, 'model-a', 'declared model can be assigned')
  assert.equal(removed.removed, true, 'declared model can be removed')
  assert.deepEqual(
    afterRemove.models.map((model) => model.modelId),
    ['model-a'],
    'only the requested model is removed'
  )
  assert.equal(afterDelete.models.length, 0, 'deleting the provider cascades models')
  assert.equal(
    afterAssignments.assignments.some((item) => item.providerId === 'e2e-static'),
    false,
    'deleting the provider cascades assignments'
  )
  assert.deepEqual(errors, [], 'renderer produced no console errors')

  console.log(`  ok  packaged app launches · ${info.name} ${info.version}`)
  console.log(`  ok  renderer URL · ${url}`)
  console.log(`  ok  isolated database · ${info.databasePath}`)
  console.log(`  ok  migrations · ${info.migrations.length}`)
  console.log(`  ok  keychain mode · ${info.keychainMode}`)
  console.log(`  ok  IPC ping · ${JSON.stringify(ping)}`)
  console.log(`  ok  InspectArguments fuse · --inspect ignored`)
  console.log(`  ok  custom provider UI · form and presets rendered`)
  console.log(`  ok  static models · declared, assigned, removed, cascaded`)
  console.log(`  ok  Node globals absent, no raw bridge, no console errors`)
  console.log('\npackaged app validation passed')
} finally {
  if (browser) await browser.close().catch(() => undefined)
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await new Promise((resolveExit) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        resolveExit()
      }, 5_000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolveExit()
      })
    })
  }
  await rm(sandbox, { recursive: true, force: true })
}
