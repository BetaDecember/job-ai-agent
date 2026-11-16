import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { _electron as electron } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const userData = await mkdtemp(join(tmpdir(), 'jobai-real-ats-'))

const TARGETS = [
  {
    source: 'greenhouse',
    company: 'Fanatics Betting & Gaming',
    title: 'Senior Platform Engineer',
    url: 'https://job-boards.greenhouse.io/fanaticsfbg/jobs/4483677009'
  },
  {
    source: 'lever',
    company: 'MoonPay',
    title: 'Senior Staff Software Engineer, Developer Platform',
    url: 'https://jobs.lever.co/moonpay/8d2db84b-1183-4165-acef-0f5e653956e3/apply'
  },
  {
    source: 'ashby',
    company: 'Dyna Robotics',
    title: 'Software Engineer, Applications',
    url: 'https://jobs.ashbyhq.com/dyna-robotics/bc58be77-e81e-4a39-bdbb-257b8f4f0dfd/application'
  }
]

let app
const results = []

try {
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

  const db = new Database(join(userData, 'job-ai-agent.db'))
  db.pragma('busy_timeout = 5000')
  const insert = db.prepare(
    `INSERT INTO jobs
       (id, source, source_job_id, title, company, company_slug, url, apply_url,
        description_text, employment_type, fetched_at, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unspecified', ?, ?)`
  )
  const now = new Date().toISOString()
  const jobs = TARGETS.map((target, index) => {
    const id = crypto.randomUUID()
    insert.run(
      id,
      target.source,
      `real-ats-${index + 1}`,
      target.title,
      target.company,
      target.company.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      target.url,
      target.url,
      'Live ATS validation target. Mapping only; nothing is submitted.',
      now,
      `real-ats-${index + 1}`
    )
    return { ...target, id }
  })
  db.close()

  for (const target of jobs) {
    const started = Date.now()
    const entry = {
      source: target.source,
      company: target.company,
      url: target.url,
      mapped: false,
      error: null,
      loadMs: 0,
      fieldCount: 0,
      proposed: 0,
      manual: 0,
      blocked: 0,
      labels: [],
      types: {},
      warnings: []
    }

    try {
      const opened = await window.evaluate(
        (jobId) => window.jobai.applications.open({ jobId }),
        target.id
      )
      entry.pageTitle = opened.page.title
      await new Promise((resolveWait) => setTimeout(resolveWait, 1500))
      const mapped = await window.evaluate(
        (sessionId) => window.jobai.applications.map({ sessionId }),
        opened.session.id
      )
      entry.loadMs = Date.now() - started
      entry.mapped = true
      entry.fieldCount = mapped.fields.length
      entry.proposed = mapped.fields.filter((field) => field.state === 'proposed').length
      entry.manual = mapped.fields.filter((field) => field.state === 'manual').length
      entry.blocked = mapped.fields.filter((field) => field.state === 'blocked').length
      entry.labels = mapped.fields.map((field) => field.label)
      entry.types = mapped.fields.reduce((counts, field) => {
        counts[field.fieldType] = (counts[field.fieldType] ?? 0) + 1
        return counts
      }, {})
      entry.fields = mapped.fields.map((field) => ({
        label: field.label,
        groupLabel: field.groupLabel,
        name: field.name,
        fieldType: field.fieldType,
        state: field.state,
        proposed: field.proposedValue !== null
      }))
      entry.warnings = mapped.session.mapReport.warnings
      entry.reportPath = mapped.session.mapReport.path
      entry.audit = [...new Set(mapped.audit.map((event) => event.action))]

      const captcha = mapped.fields.find(
        (field) => /captcha|recaptcha|hcaptcha/i.test(field.label) && field.state !== 'blocked'
      )
      entry.captchaExposed = Boolean(captcha)

      await window.evaluate(
        (sessionId) => window.jobai.applications.close({ sessionId }),
        opened.session.id
      )
    } catch (cause) {
      entry.error = cause instanceof Error ? cause.message : String(cause)
      entry.loadMs = Date.now() - started
    }

    results.push(entry)
    console.log(`\n${target.source.toUpperCase()} · ${target.company}`)
    if (entry.error) {
      console.log(`  error: ${entry.error}`)
      continue
    }
    console.log(`  ${entry.fieldCount} controls in ${entry.loadMs} ms`)
    console.log(`  proposed ${entry.proposed} · manual ${entry.manual} · blocked ${entry.blocked}`)
    console.log(`  types ${JSON.stringify(entry.types)}`)
    console.log(`  labels: ${entry.labels.slice(0, 20).join(' | ')}`)
    if (entry.warnings.length > 0) console.log(`  warnings: ${entry.warnings.join(' | ')}`)
    if (entry.captchaExposed) console.log('  WARNING: CAPTCHA control was not blocked')
  }
} catch (cause) {
  results.push({ fatal: cause instanceof Error ? (cause.stack ?? cause.message) : String(cause) })
  console.error(cause)
} finally {
  if (app) await app.close().catch(() => {})
  await rm(userData, { recursive: true, force: true })
}

const report = { measuredAt: new Date().toISOString(), results }
await writeFile(join(here, 'real-ats-results.json'), `${JSON.stringify(report, null, 2)}\n`)

const mapped = results.filter((entry) => entry.mapped)
console.log(
  `\n${mapped.length}/${TARGETS.length} live ATS forms mapped. Nothing was filled or submitted.`
)
if (mapped.length !== TARGETS.length || mapped.some((entry) => entry.captchaExposed)) {
  process.exitCode = 1
}
