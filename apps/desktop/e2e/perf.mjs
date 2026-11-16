import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { _electron as electron } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const outDir = resolve(appDir, 'out', 'renderer')
const userData = await mkdtemp(join(tmpdir(), 'jobai-perf-'))

const BUDGETS = {
  coldStartMs: 2500,
  databaseBootMs: 300,
  rendererGzipBytes: 400 * 1024,
  idleMemoryMb: 350
}

function mb(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10
}

async function gzipBytesOf(dir, extension) {
  const names = (await readdir(dir)).filter((name) => name.endsWith(extension))
  let total = 0
  for (const name of names) {
    const data = await readFile(join(dir, name))
    total += gzipSync(data).byteLength
  }
  return total
}

let electronApp
const result = { measuredAt: new Date().toISOString(), budgets: BUDGETS }

try {
  const launchedAt = performance.now()
  electronApp = await electron.launch({
    args: ['.'],
    cwd: appDir,
    env: { ...process.env, JOB_AI_USER_DATA: userData },
    timeout: 30_000
  })

  const window = await electronApp.firstWindow({ timeout: 30_000 })
  const windowAt = performance.now()
  await window.waitForLoadState('domcontentloaded')
  await window.waitForFunction(
    () => typeof window.jobai === 'object' && typeof window.jobai.app?.ping === 'function',
    undefined,
    { timeout: 15_000 }
  )
  const readyAt = performance.now()

  const info = await window.evaluate(() => window.jobai.app.info())
  const assets = join(outDir, 'assets')
  const jsGzip = await gzipBytesOf(assets, '.js')
  const cssGzip = await gzipBytesOf(assets, '.css')

  await new Promise((resolveWait) => setTimeout(resolveWait, 3000))
  const metrics = await electronApp.evaluate(({ app }) => app.getAppMetrics())
  const workingSetKb = metrics.reduce(
    (sum, metric) => sum + (metric.memory?.workingSetSize ?? 0),
    0
  )

  result.coldStartMs = Math.round(readyAt - launchedAt)
  result.windowReadyMs = Math.round(windowAt - launchedAt)
  result.databaseBootMs = info.databaseBootMs
  result.databaseBytes = info.databaseBytes
  result.migrations = info.migrations.length
  result.rendererJsGzipBytes = jsGzip
  result.rendererCssGzipBytes = cssGzip
  result.rendererBundleGzipBytes = jsGzip + cssGzip
  result.idleMemoryMb = mb(workingSetKb * 1024)
  result.processes = metrics.map((metric) => ({
    type: metric.type,
    memoryMb: mb((metric.memory?.workingSetSize ?? 0) * 1024)
  }))

  result.checks = {
    coldStart: result.coldStartMs < BUDGETS.coldStartMs,
    databaseBoot: result.databaseBootMs < BUDGETS.databaseBootMs,
    rendererBundle: jsGzip < BUDGETS.rendererGzipBytes,
    idleMemory: result.idleMemoryMb < BUDGETS.idleMemoryMb
  }
} catch (cause) {
  result.error = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause)
  result.checks = {}
} finally {
  if (electronApp) await electronApp.close().catch(() => {})
  await rm(userData, { recursive: true, force: true })
}

await writeFile(join(here, 'perf-results.json'), `${JSON.stringify(result, null, 2)}\n`)

const rows = [
  ['Cold start', `${result.coldStartMs ?? '-'} ms`, `< ${BUDGETS.coldStartMs} ms`],
  ['Fresh migration', `${result.databaseBootMs ?? '-'} ms`, `< ${BUDGETS.databaseBootMs} ms`],
  [
    'Renderer JS gzip',
    `${result.rendererJsGzipBytes ?? '-'} B`,
    `< ${BUDGETS.rendererGzipBytes} B`
  ],
  ['Idle memory', `${result.idleMemoryMb ?? '-'} MB`, `< ${BUDGETS.idleMemoryMb} MB`]
]

console.log('\n  measurement          actual            budget')
for (const [name, actual, budget] of rows) {
  console.log(`  ${name.padEnd(20)} ${actual.padEnd(17)} ${budget}`)
}
console.log(`\n  renderer CSS gzip    ${result.rendererCssGzipBytes ?? '-'} B`)
console.log(
  `  database              ${result.databaseBytes ?? '-'} B, ${result.migrations ?? '-'} migrations`
)
console.log(`  processes             ${JSON.stringify(result.processes ?? [])}`)

if (result.error) {
  console.error(`\n${result.error}`)
  process.exitCode = 1
} else if (Object.values(result.checks).some((passed) => !passed)) {
  console.error('\nOne or more performance budgets were exceeded.')
  process.exitCode = 1
} else {
  console.log('\nAll measured budgets passed.')
}
