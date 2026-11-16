import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const userData = await mkdtemp(join(tmpdir(), 'jobai-profile-'))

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
    () => typeof window.jobai === 'object' && typeof window.jobai.profile?.save === 'function',
    undefined,
    { timeout: 15_000 }
  )

  await window
    .locator('nav')
    .getByRole('button', { name: /^Profile/ })
    .click()
  await window.locator('h1', { hasText: 'Profile' }).waitFor({ timeout: 10_000 })

  await check('profile page renders identity and resumes cards', async () => {
    for (const title of ['Identity', 'Resumes']) {
      assert.ok(await window.locator('h3', { hasText: title }).first().isVisible(), title)
    }
    assert.ok(await window.getByRole('button', { name: 'Save profile' }).isVisible())
    assert.ok(await window.getByRole('button', { name: 'Import resume' }).isVisible())
  })

  await check('saving a profile round-trips through IPC', async () => {
    await window.getByLabel('Full name').fill('E2E Person')
    await window.getByLabel('Headline').fill('Staff backend engineer')
    await window.getByLabel('Must-have skills').fill('TypeScript, SQL')
    await window.getByRole('button', { name: 'Save profile' }).click()
    await window.locator('text=Profile saved').waitFor({ timeout: 10_000 })
  })

  await check('saved profile appears in grounded context', async () => {
    await window.locator('h3', { hasText: 'What agents see' }).waitFor({ timeout: 10_000 })
    const context = await window
      .locator('h3', { hasText: 'What agents see' })
      .evaluate((element) => element.closest('div[class*="rounded-[10px]"]')?.textContent ?? '')
    assert.match(context, /E2E Person/)
    assert.match(context, /Staff backend engineer/)
    assert.match(context, /TypeScript, SQL/)
  })

  await check('adding and removing a link updates the form', async () => {
    await window.getByRole('button', { name: 'Add link' }).click()
    await window.getByPlaceholder('Label').fill('GitHub')
    await window.getByPlaceholder('https://…').fill('https://example.com')
    await window.getByRole('button', { name: 'Remove' }).click()
    assert.equal(await window.getByPlaceholder('Label').count(), 0)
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
