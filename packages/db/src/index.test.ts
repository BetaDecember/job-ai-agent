import { describe, expect, it } from 'vitest'
import type { JobPosting, SearchPlan } from '@job-ai/core'
import {
  applyDiscovery,
  clearAssignment,
  getAssignment,
  listAssignments,
  setAssignment,
  appliedMigrations,
  createResumeVariant,
  declareModels,
  deleteCustomProvider,
  deleteDeclaredModel,
  deleteResumeVariant,
  getProfile,
  getModelRow,
  getProvider,
  listResumeBlocks,
  listResumeVariants,
  listModels,
  listProviders,
  saveProfile,
  setDefaultResumeVariant,
  upsertCustomProvider,
  upsertProbedModel,
  closeDatabase,
  completeEnrichment,
  countJobs,
  countPendingEnrichments,
  createSearchRun,
  deleteSavedSearch,
  enqueueEnrichment,
  failEnrichment,
  finishSearchRun,
  getJob,
  getSavedSearch,
  getSearchRun,
  getSetting,
  listJobs,
  listSavedSearches,
  listSearchRuns,
  pendingEnrichments,
  saveJob,
  saveSavedSearch,
  listSettings,
  migrate,
  MigrationError,
  migrations,
  openDatabase,
  setSetting,
  type Migration
} from './index'

const at = (iso: string) => () => iso

function fresh() {
  const db = openDatabase({ path: ':memory:' })
  migrate(db, migrations, { now: at('2026-10-22T10:00:00.000Z') })
  return db
}

describe('migrations', () => {
  it('applies the initial schema to an empty database', () => {
    const db = openDatabase({ path: ':memory:' })
    const result = migrate(db, migrations, { now: at('2026-10-22T10:00:00.000Z') })
    expect(result.applied).toEqual(migrations.map((migration) => migration.id))
    expect(result.skipped).toEqual([])
    expect(appliedMigrations(db)).toHaveLength(migrations.length)
    closeDatabase(db)
  })

  it('is idempotent', () => {
    const db = fresh()
    const second = migrate(db, migrations, { now: at('2026-10-22T11:00:00.000Z') })
    expect(second.applied).toEqual([])
    expect(second.skipped).toEqual(migrations.map((migration) => migration.id))
    closeDatabase(db)
  })

  it('refuses to run when an applied migration was edited', () => {
    const db = fresh()
    const tampered: Migration[] = [{ id: '001_init', sql: 'SELECT 1;' }]
    expect(() => migrate(db, tampered)).toThrow(MigrationError)
    closeDatabase(db)
  })

  it('creates every documented table', () => {
    const db = fresh()
    const names = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as {
        name: string
      }[]
    ).map((row) => row.name)

    for (const table of [
      'agent_runs',
      'application_answers',
      'applications',
      'connectors',
      'cover_letters',
      'job_locations',
      'job_matches',
      'job_queue',
      'jobs',
      'llm_calls',
      'profile',
      'resume_blocks',
      'resume_variants',
      'schema_migrations',
      'search_runs',
      'secrets',
      'settings'
    ]) {
      expect(names).toContain(table)
    }
    closeDatabase(db)
  })
})

describe('schema invariants', () => {
  it('allows exactly one profile row', () => {
    const db = fresh()
    const insert = db.prepare('INSERT INTO profile (id, created_at, updated_at) VALUES (?, ?, ?)')
    insert.run('me', 'x', 'x')
    expect(() => insert.run('someone-else', 'x', 'x')).toThrow()
    closeDatabase(db)
  })

  it('allows exactly one default resume variant', () => {
    const db = fresh()
    const insert = db.prepare(
      'INSERT INTO resume_variants (id, name, source_format, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    insert.run('v1', 'Base', 'pdf', 1, 'x', 'x')
    expect(() => insert.run('v2', 'Tailored', 'generated', 1, 'x', 'x')).toThrow()
    insert.run('v3', 'Other', 'manual', 0, 'x', 'x')
    closeDatabase(db)
  })

  it('rejects a match score outside 0-100', () => {
    const db = fresh()
    db.prepare(
      "INSERT INTO jobs (id, source, source_job_id, title, company, url, fetched_at) VALUES ('j1','remoteok','1','Engineer','Acme','https://x.test/1','x')"
    ).run()
    const insert = db.prepare(
      'INSERT INTO job_matches (id, job_id, profile_hash, score, verdict, rationale, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    expect(() => insert.run('m1', 'j1', 'h', 101, 'strong', 'r', 'm', 'x')).toThrow()
    closeDatabase(db)
  })

  it('cascades deletes from jobs to locations', () => {
    const db = fresh()
    db.prepare(
      "INSERT INTO jobs (id, source, source_job_id, title, company, url, fetched_at) VALUES ('j1','remoteok','1','Engineer','Acme','https://x.test/1','x')"
    ).run()
    db.prepare(
      "INSERT INTO job_locations (job_id, raw, scope) VALUES ('j1','Remote (US)','country')"
    ).run()
    db.prepare("DELETE FROM jobs WHERE id = 'j1'").run()
    const count = db.prepare('SELECT COUNT(*) AS n FROM job_locations').get() as { n: number }
    expect(count.n).toBe(0)
    closeDatabase(db)
  })
})

describe('settings repository', () => {
  it('reports a missing key without inventing a value', () => {
    const db = fresh()
    expect(getSetting(db, 'missing')).toEqual({ found: false })
    closeDatabase(db)
  })

  it('round-trips structured values', () => {
    const db = fresh()
    const updatedAt = setSetting(
      db,
      'ui.density',
      { mode: 'compact', rows: 28 },
      at('2026-10-22T12:00:00.000Z')
    )
    expect(updatedAt).toBe('2026-10-22T12:00:00.000Z')
    expect(getSetting(db, 'ui.density')).toEqual({
      found: true,
      value: { mode: 'compact', rows: 28 },
      updatedAt: '2026-10-22T12:00:00.000Z'
    })
    closeDatabase(db)
  })

  it('overwrites an existing key', () => {
    const db = fresh()
    setSetting(db, 'a', 1, at('2026-10-22T12:00:00.000Z'))
    setSetting(db, 'a', 2, at('2026-10-22T13:00:00.000Z'))
    expect(getSetting(db, 'a')).toEqual({
      found: true,
      value: 2,
      updatedAt: '2026-10-22T13:00:00.000Z'
    })
    closeDatabase(db)
  })

  it('lists keys in a stable order', () => {
    const db = fresh()
    setSetting(db, 'b', true)
    setSetting(db, 'a', false)
    expect(listSettings(db).map((row) => row.key)).toEqual(['a', 'b'])
    closeDatabase(db)
  })
})

describe('providers', () => {
  it('seeds the two built-in endpoints', () => {
    const db = fresh()
    const providers = listProviders(db)
    expect(providers.map((provider) => provider.id)).toEqual(['nvidia-nim', 'openrouter'])
    expect(providers.every((provider) => provider.kind === 'builtin')).toBe(true)
    closeDatabase(db)
  })

  it('creates and updates a custom provider', () => {
    const db = fresh()
    const created = upsertCustomProvider(
      db,
      {
        id: 'lm-studio',
        label: 'LM Studio',
        baseUrl: 'http://127.0.0.1:1234/v1',
        authStyle: 'none',
        headerName: null,
        modelsPath: '/models',
        discovery: 'discover'
      },
      '2026-10-23T10:00:00.000Z'
    )
    expect(created.kind).toBe('custom')

    const updated = upsertCustomProvider(
      db,
      {
        id: 'lm-studio',
        label: 'LM Studio local',
        baseUrl: 'http://127.0.0.1:1234/v1',
        authStyle: 'none',
        headerName: null,
        modelsPath: '/v1/models',
        discovery: 'discover'
      },
      '2026-10-23T11:00:00.000Z'
    )
    expect(updated.label).toBe('LM Studio local')
    expect(updated.modelsPath).toBe('/v1/models')
    expect(updated.updatedAt).toBe('2026-10-23T11:00:00.000Z')
    closeDatabase(db)
  })

  it('refuses to modify or delete a built-in provider', () => {
    const db = fresh()
    expect(() =>
      upsertCustomProvider(
        db,
        {
          id: 'openrouter',
          label: 'Hijack',
          baseUrl: 'https://example.com/v1',
          authStyle: 'none',
          headerName: null,
          modelsPath: '/models',
          discovery: 'discover'
        },
        '2026-10-23T10:00:00.000Z'
      )
    ).toThrow()
    expect(deleteCustomProvider(db, 'openrouter')).toBe(false)
    expect(getProvider(db, 'openrouter')?.label).toBe('OpenRouter')
    closeDatabase(db)
  })
})

describe('model cache', () => {
  const discovered = [
    {
      modelId: 'model-a',
      label: 'Model A',
      contextLength: 8192,
      promptPricePerMillion: 1,
      completionPricePerMillion: 2,
      modality: 'text->text',
      raw: { id: 'model-a' }
    },
    {
      modelId: 'model-b',
      label: null,
      contextLength: null,
      promptPricePerMillion: null,
      completionPricePerMillion: null,
      modality: null,
      raw: { id: 'model-b' }
    }
  ]

  it('records discovery and keeps unseen rows as unavailable', () => {
    const db = fresh()
    const first = applyDiscovery(db, 'openrouter', discovered, '2026-10-23T10:00:00.000Z', 1000)
    expect(first).toEqual({ discovered: 2, unavailable: 0 })

    const second = applyDiscovery(
      db,
      'openrouter',
      [discovered[0]!],
      '2026-10-23T10:05:00.000Z',
      1000
    )
    expect(second).toEqual({ discovered: 1, unavailable: 1 })

    const rows = listModels(db, 'openrouter')
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.modelId === 'model-b')?.available).toBe(false)
    closeDatabase(db)
  })

  it('does not erase known capability when a later payload omits it', () => {
    const db = fresh()
    applyDiscovery(db, 'openrouter', discovered, '2026-10-23T10:00:00.000Z', 1000)
    applyDiscovery(
      db,
      'openrouter',
      [{ ...discovered[0]!, contextLength: null, promptPricePerMillion: null }],
      '2026-10-23T10:05:00.000Z',
      1000
    )
    const row = getModelRow(db, 'openrouter', 'model-a')
    expect(row?.capability.contextLength).toBe(8192)
    expect(row?.capability.promptPricePerMillion).toBe(1)
    closeDatabase(db)
  })

  it('stores a probe result and preserves the discovered source', () => {
    const db = fresh()
    applyDiscovery(db, 'openrouter', discovered, '2026-10-23T10:00:00.000Z', 1000)
    const probed = upsertProbedModel(
      db,
      'openrouter',
      'model-a',
      {
        contextLength: null,
        supportsTools: true,
        structuredOutput: 'json_schema',
        promptPricePerMillion: null,
        completionPricePerMillion: null,
        modality: null,
        probeVersion: 1
      },
      '2026-10-23T10:10:00.000Z'
    )
    expect(probed.source).toBe('discovered')
    expect(probed.capability.supportsTools).toBe(true)
    expect(probed.capability.probedAt).toBe('2026-10-23T10:10:00.000Z')

    const declared = upsertProbedModel(
      db,
      'openrouter',
      'typed-model',
      {
        contextLength: 4096,
        supportsTools: false,
        structuredOutput: 'repair',
        promptPricePerMillion: null,
        completionPricePerMillion: null,
        modality: null,
        probeVersion: 1
      },
      '2026-10-23T10:11:00.000Z'
    )
    expect(declared.source).toBe('declared')
    expect(declared.available).toBe(true)
    closeDatabase(db)
  })

  it('declares manual model ids and keeps them through discovery', () => {
    const db = fresh()
    const declared = declareModels(db, 'openrouter', ['manual-model'], '2026-10-23T10:00:00.000Z')
    expect(declared).toHaveLength(1)
    expect(declared[0]?.source).toBe('declared')
    expect(declared[0]?.available).toBe(true)

    applyDiscovery(db, 'openrouter', [discovered[0]!], '2026-10-23T10:05:00.000Z', 1000)
    const manual = getModelRow(db, 'openrouter', 'manual-model')
    expect(manual?.available).toBe(true)
    expect(manual?.source).toBe('declared')
    expect(listModels(db, 'openrouter')).toHaveLength(2)
    closeDatabase(db)
  })

  it('declares the same id only once', () => {
    const db = fresh()
    declareModels(db, 'openrouter', ['manual-model'], '2026-10-23T10:00:00.000Z')
    declareModels(db, 'openrouter', ['manual-model'], '2026-10-23T10:01:00.000Z')
    expect(listModels(db, 'openrouter')).toHaveLength(1)
    closeDatabase(db)
  })

  it('removes declared models but never discovered ones', () => {
    const db = fresh()
    declareModels(db, 'openrouter', ['manual-model'], '2026-10-23T10:00:00.000Z')
    applyDiscovery(db, 'openrouter', discovered, '2026-10-23T10:00:00.000Z', 1000)

    expect(deleteDeclaredModel(db, 'openrouter', 'manual-model')).toBe(true)
    expect(getModelRow(db, 'openrouter', 'manual-model')).toBeNull()

    expect(deleteDeclaredModel(db, 'openrouter', 'model-a')).toBe(false)
    expect(getModelRow(db, 'openrouter', 'model-a')).not.toBeNull()
    closeDatabase(db)
  })

  it('cascades model rows when a custom provider is deleted', () => {
    const db = fresh()
    upsertCustomProvider(
      db,
      {
        id: 'local',
        label: 'Local',
        baseUrl: 'http://127.0.0.1:9999/v1',
        authStyle: 'none',
        headerName: null,
        modelsPath: '/models',
        discovery: 'discover'
      },
      '2026-10-23T10:00:00.000Z'
    )
    applyDiscovery(db, 'local', discovered, '2026-10-23T10:00:00.000Z', 1000)
    expect(listModels(db, 'local')).toHaveLength(2)

    expect(deleteCustomProvider(db, 'local')).toBe(true)
    expect(listModels(db, 'local')).toHaveLength(0)
    expect(getProvider(db, 'local')).toBeNull()
    closeDatabase(db)
  })
})

describe('model assignments', () => {
  const seedModel = (db: Parameters<typeof listModels>[0]) =>
    applyDiscovery(
      db,
      'openrouter',
      [
        {
          modelId: 'scout-model',
          label: 'Scout',
          contextLength: 128000,
          promptPricePerMillion: 1,
          completionPricePerMillion: 2,
          modality: 'text->text',
          raw: { id: 'scout-model' }
        }
      ],
      '2026-10-23T10:00:00.000Z',
      1000
    )

  it('binds a role and replaces the previous binding', () => {
    const db = fresh()
    seedModel(db)
    const first = setAssignment(
      db,
      'scout',
      'openrouter',
      'scout-model',
      '2026-10-23T10:00:00.000Z'
    )
    expect(first.role).toBe('scout')
    expect(listAssignments(db)).toHaveLength(1)

    setAssignment(db, 'analyst', 'openrouter', 'scout-model', '2026-10-23T10:01:00.000Z')
    setAssignment(db, 'scout', 'openrouter', 'scout-model', '2026-10-23T10:02:00.000Z')
    expect(listAssignments(db)).toHaveLength(2)
    expect(getAssignment(db, 'scout')?.updatedAt).toBe('2026-10-23T10:02:00.000Z')
    closeDatabase(db)
  })

  it('refuses a model that discovery never returned', () => {
    const db = fresh()
    expect(() =>
      setAssignment(db, 'scout', 'openrouter', 'ghost', '2026-10-23T10:00:00.000Z')
    ).toThrow()
    expect(listAssignments(db)).toHaveLength(0)
    closeDatabase(db)
  })

  it('clears one role without touching the others', () => {
    const db = fresh()
    seedModel(db)
    setAssignment(db, 'scout', 'openrouter', 'scout-model', '2026-10-23T10:00:00.000Z')
    setAssignment(db, 'writer', 'openrouter', 'scout-model', '2026-10-23T10:00:00.000Z')

    expect(clearAssignment(db, 'scout')).toBe(true)
    expect(clearAssignment(db, 'scout')).toBe(false)
    expect(listAssignments(db).map((row) => row.role)).toEqual(['writer'])
    closeDatabase(db)
  })

  it('survives a model going unavailable but not a provider deletion', () => {
    const db = fresh()
    seedModel(db)
    setAssignment(db, 'scout', 'openrouter', 'scout-model', '2026-10-23T10:00:00.000Z')
    applyDiscovery(db, 'openrouter', [], '2026-10-23T10:05:00.000Z', 1000)
    expect(getAssignment(db, 'scout')?.modelId).toBe('scout-model')

    upsertCustomProvider(
      db,
      {
        id: 'temp',
        label: 'Temp',
        baseUrl: 'https://example.com/v1',
        authStyle: 'none',
        headerName: null,
        modelsPath: '/models',
        discovery: 'discover'
      },
      '2026-10-23T10:00:00.000Z'
    )
    applyDiscovery(
      db,
      'temp',
      [
        {
          modelId: 'temp-model',
          label: null,
          contextLength: null,
          promptPricePerMillion: null,
          completionPricePerMillion: null,
          modality: null,
          raw: {}
        }
      ],
      '2026-10-23T10:00:00.000Z',
      1000
    )
    setAssignment(db, 'writer', 'temp', 'temp-model', '2026-10-23T10:00:00.000Z')
    deleteCustomProvider(db, 'temp')
    expect(listAssignments(db).map((row) => row.role)).toEqual(['scout'])
    closeDatabase(db)
  })
})

describe('profile repository', () => {
  const draft = {
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    phone: '+1 415 555 0134',
    headline: 'Backend engineer',
    summary: 'Builds distributed systems.',
    city: 'Lisbon',
    countryCode: 'PT',
    links: [{ label: 'GitHub', url: 'https://github.com/janedoe' }],
    workPreferences: {
      remoteOnly: true,
      timezone: 'Europe/Lisbon',
      seniority: 'senior' as const,
      mustHaveSkills: ['TypeScript', 'PostgreSQL']
    }
  }

  it('returns null before the first save', () => {
    const db = fresh()
    expect(getProfile(db)).toBeNull()
    closeDatabase(db)
  })

  it('round-trips links and work preferences', () => {
    const db = fresh()
    const saved = saveProfile(db, draft, '2026-10-23T10:00:00.000Z')
    expect(saved.links).toEqual(draft.links)
    expect(saved.workPreferences).toEqual(draft.workPreferences)
    expect(saved.updatedAt).toBe('2026-10-23T10:00:00.000Z')
    closeDatabase(db)
  })

  it('updates in place and keeps created_at', () => {
    const db = fresh()
    saveProfile(db, draft, '2026-10-23T10:00:00.000Z')
    const updated = saveProfile(
      db,
      { ...draft, headline: 'Staff engineer' },
      '2026-10-23T11:00:00.000Z'
    )
    expect(updated.headline).toBe('Staff engineer')
    expect(updated.updatedAt).toBe('2026-10-23T11:00:00.000Z')

    const row = db.prepare('SELECT created_at FROM profile WHERE id = ?').get('me') as {
      created_at: string
    }
    expect(row.created_at).toBe('2026-10-23T10:00:00.000Z')
    closeDatabase(db)
  })
})

describe('resume repository', () => {
  const vid = (suffix: string) => `00000000-0000-4000-8000-00000000000${suffix}`
  const variant = (suffix: string, isDefault = false) => ({
    id: vid(suffix),
    name: `Resume ${suffix}`,
    sourceFormat: 'pdf' as const,
    sourcePath: `/tmp/${suffix}.pdf`,
    isDefault,
    now: '2026-10-23T10:00:00.000Z',
    blocks: [
      {
        id: vid(suffix),
        kind: 'summary' as const,
        ordinal: 0,
        text: 'A summary',
        meta: { evidence: { start: 0, end: 9, line: 0 } }
      }
    ]
  })

  it('makes the first variant the default automatically', () => {
    const db = fresh()
    const created = createResumeVariant(db, variant('a'))
    expect(created.isDefault).toBe(true)
    expect(listResumeVariants(db)).toHaveLength(1)
    expect(listResumeVariants(db)[0]?.blockCount).toBe(1)
    closeDatabase(db)
  })

  it('keeps exactly one default when switching', () => {
    const db = fresh()
    createResumeVariant(db, variant('a'))
    createResumeVariant(db, variant('b'))
    expect(listResumeVariants(db).filter((row) => row.isDefault)).toHaveLength(1)

    const promoted = setDefaultResumeVariant(db, vid('b'), '2026-10-23T12:00:00.000Z')
    expect(promoted?.isDefault).toBe(true)
    const defaults = listResumeVariants(db).filter((row) => row.isDefault)
    expect(defaults.map((row) => row.id)).toEqual([vid('b')])
    closeDatabase(db)
  })

  it('cascades blocks and promotes a survivor when the default is deleted', () => {
    const db = fresh()
    createResumeVariant(db, variant('a'))
    createResumeVariant(db, variant('b'))
    expect(deleteResumeVariant(db, vid('a'))).toBe(true)

    expect(listResumeBlocks(db, vid('a'))).toHaveLength(0)
    const remaining = listResumeVariants(db)
    expect(remaining).toHaveLength(1)
    expect(remaining[0]?.isDefault).toBe(true)
    closeDatabase(db)
  })

  it('returns false when deleting an unknown variant', () => {
    const db = fresh()
    expect(deleteResumeVariant(db, '00000000-0000-4000-8000-0000000000ff')).toBe(false)
    closeDatabase(db)
  })
})

function posting(overrides: Partial<JobPosting> = {}): JobPosting {
  return {
    id: '00000000-0000-4000-8000-0000000000a1',
    source: 'remoteok',
    sourceJobId: 'remoteok-1',
    title: 'Backend Engineer',
    company: 'Acme',
    companySlug: 'acme',
    url: 'https://example.com/jobs/1',
    applyUrl: null,
    descriptionText: null,
    employmentType: 'full_time',
    salary: { min: null, max: null, currency: null, period: null },
    postedAt: '2026-10-20T00:00:00.000Z',
    fetchedAt: '2026-10-23T10:00:00.000Z',
    enrichedAt: null,
    locations: [
      {
        raw: 'Remote (PT)',
        scope: 'country',
        workMode: 'remote',
        countryCodes: ['PT'],
        region: null,
        city: null,
        confidence: 0.9,
        evidence: 'PT',
        isPrimary: true
      }
    ],
    ...overrides
  }
}

const SEARCH: SearchPlan = {
  titles: ['Backend Engineer'],
  titleMode: 'any',
  location: { kind: 'remote_anywhere' },
  datePosted: '7d',
  sources: ['remoteok'],
  maxPerSource: 50,
  remoteOnly: true
}

describe('jobs and discovery queue', () => {
  it('upserts by source identity and keeps enrichment', () => {
    const db = fresh()
    const first = saveJob(db, posting())
    expect(first.inserted).toBe(true)

    const enriched = saveJob(
      db,
      posting({ descriptionText: 'Full description', enrichedAt: '2026-10-23T11:00:00.000Z' })
    )
    expect(enriched.inserted).toBe(false)
    expect(enriched.id).toBe(first.id)

    const indexOnly = saveJob(db, posting())
    expect(indexOnly.enrichedAt).toBe('2026-10-23T11:00:00.000Z')

    const stored = getJob(db, first.id)
    expect(stored?.descriptionText).toBe('Full description')
    expect(stored?.locations[0]?.countryCodes).toEqual(['PT'])
    closeDatabase(db)
  })

  it('lists jobs with source and text filters', () => {
    const db = fresh()
    saveJob(db, posting())
    saveJob(
      db,
      posting({
        id: '00000000-0000-4000-8000-0000000000b2',
        source: 'remotive',
        sourceJobId: 'remotive-1',
        title: 'Platform Engineer',
        company: 'Globex',
        url: 'https://example.com/jobs/2',
        postedAt: '2026-10-22T00:00:00.000Z'
      })
    )

    expect(listJobs(db).map((job) => job.title)).toEqual(['Platform Engineer', 'Backend Engineer'])
    expect(listJobs(db, { source: 'remoteok' })).toHaveLength(1)
    expect(listJobs(db, { query: 'Globex' })[0]?.company).toBe('Globex')
    expect(listJobs(db, { limit: 1 })).toHaveLength(1)
    expect(countJobs(db)).toBe(2)
    expect(countJobs(db, { source: 'remotive' })).toBe(1)
    closeDatabase(db)
  })

  it('queues, completes and fails enrichments', () => {
    const db = fresh()
    const saved = saveJob(db, posting())

    const queueId = enqueueEnrichment(db, saved.id, '2026-10-23T12:00:00.000Z')
    expect(queueId).not.toBeNull()
    expect(enqueueEnrichment(db, saved.id, '2026-10-23T12:01:00.000Z')).toBe(queueId)
    expect(countPendingEnrichments(db)).toBe(1)

    const queued = pendingEnrichments(db, 10)
    expect(queued[0]?.posting.id).toBe(saved.id)
    expect(queued[0]?.posting.locations).toHaveLength(1)

    if (!queueId) throw new Error('queue id missing')
    completeEnrichment(
      db,
      queueId,
      { ...queued[0]!.posting, descriptionText: 'Enriched text' },
      '2026-10-23T12:02:00.000Z'
    )
    expect(countPendingEnrichments(db)).toBe(0)
    expect(getJob(db, saved.id)?.descriptionText).toBe('Enriched text')

    const second = saveJob(db, posting({ sourceJobId: 'remoteok-2', url: 'https://example.com/2' }))
    const secondQueue = enqueueEnrichment(db, second.id, '2026-10-23T12:03:00.000Z')
    if (!secondQueue) throw new Error('second queue missing')
    failEnrichment(db, secondQueue, 'blocked', '2026-10-23T12:04:00.000Z')

    const row = db
      .prepare('SELECT state, attempts, last_error FROM job_queue WHERE id = ?')
      .get(secondQueue)
    expect(row).toMatchObject({ state: 'failed', attempts: 1, last_error: 'blocked' })
    closeDatabase(db)
  })
})

describe('saved searches and runs', () => {
  it('round-trips a plan and updates on save', () => {
    const db = fresh()
    const saved = saveSavedSearch(
      db,
      { name: 'EU backend', plan: SEARCH },
      '2026-10-23T12:00:00.000Z'
    )
    expect(saved.plan).toEqual(SEARCH)
    expect(listSavedSearches(db)).toHaveLength(1)

    const updated = saveSavedSearch(
      db,
      {
        id: saved.id,
        name: 'EU backend v2',
        plan: { ...SEARCH, datePosted: '24h' },
        enabled: false
      },
      '2026-10-23T13:00:00.000Z'
    )
    expect(updated.name).toBe('EU backend v2')
    expect(updated.plan.datePosted).toBe('24h')
    expect(updated.enabled).toBe(false)
    expect(getSavedSearch(db, saved.id)?.name).toBe('EU backend v2')

    expect(deleteSavedSearch(db, saved.id)).toBe(true)
    expect(listSavedSearches(db)).toHaveLength(0)
    closeDatabase(db)
  })

  it('records a run and stamps the saved search', () => {
    const db = fresh()
    const saved = saveSavedSearch(db, { name: 'Run me', plan: SEARCH }, '2026-10-23T12:00:00.000Z')
    const run = createSearchRun(
      db,
      { savedSearchId: saved.id, plan: SEARCH },
      '2026-10-23T12:10:00.000Z'
    )
    expect(run.status).toBe('running')
    expect(getSearchRun(db, run.id)?.status).toBe('running')

    finishSearchRun(
      db,
      { id: run.id, status: 'ok', foundCount: 12, newCount: 3 },
      '2026-10-23T12:11:00.000Z'
    )

    const finished = listSearchRuns(db)[0]
    expect(finished).toMatchObject({ status: 'ok', foundCount: 12, newCount: 3 })
    expect(getSearchRun(db, run.id)?.status).toBe('ok')
    expect(getSavedSearch(db, saved.id)?.lastRunAt).toBe('2026-10-23T12:11:00.000Z')
    closeDatabase(db)
  })
})
