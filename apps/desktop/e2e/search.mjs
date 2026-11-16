import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const userData = await mkdtemp(join(tmpdir(), 'jobai-search-'))

const failures = []
const checks = []

async function check(name, run) {
  try {
    await run()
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
    () => typeof window.jobai === 'object' && typeof window.jobai.search?.compile === 'function',
    undefined,
    { timeout: 15_000 }
  )

  await window
    .locator('nav')
    .getByRole('button', { name: /^Search/ })
    .click()
  await window.locator('h1', { hasText: 'Search' }).waitFor({ timeout: 10_000 })

  await check('search page renders all sections', async () => {
    for (const title of ['Roles', 'Location', 'Sources', 'Plan preview', 'Saved searches']) {
      assert.ok(await window.locator('h3', { hasText: title }).first().isVisible(), title)
    }
  })

  await check('editing roles compiles a plan locally', async () => {
    await window.getByLabel('Job titles').fill('Backend Engineer\nPlatform Engineer')
    await window.locator('text=Max jobs').waitFor({ timeout: 10_000 })
    assert.ok(await window.getByRole('button', { name: 'Run discovery' }).isEnabled())
  })

  await check('changing location recompiles without error', async () => {
    await window.getByLabel('Scope').selectOption('city')
    await window.getByLabel('City', { exact: true }).fill('Lisbon')
    await window.getByPlaceholder('PT').fill('PT')
    await window.locator('text=Max jobs').waitFor({ timeout: 10_000 })
  })

  await check('saving a search round-trips through IPC', async () => {
    await window.getByLabel('Name').fill('E2E search')
    await window.getByRole('button', { name: 'Save search' }).click()
    await window.locator('text=Saved “E2E search”').waitFor({ timeout: 10_000 })
    await window.locator('text=E2E search').first().waitFor()
    assert.ok(await window.getByRole('button', { name: 'Update search' }).isVisible())
  })

  await check('new resets the form', async () => {
    await window.getByRole('button', { name: 'New' }).click()
    assert.equal(await window.getByLabel('Name').inputValue(), '')
    assert.equal(await window.getByLabel('Job titles').inputValue(), '')
  })

  await check('no console errors', () =>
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
