import { z } from 'zod'
import { agentRole, assignmentRecord } from '../domain/agent'
import { uuid } from '../domain/common'
import { jobMatch, jobPosting } from '../domain/job'
import {
  profile,
  profileDraft,
  resumeBlock,
  resumeDraftBlock,
  resumePreview,
  resumeVariant
} from '../domain/profile'
import { searchPlan, sourceId, titleMode } from '../domain/search-plan'
import { secretLabel, secretProvider, secretSummary, secretWrite } from '../domain/secret'
import {
  modelEntry,
  modelsDeclareInput,
  modelsDeclareOutput,
  modelsRefreshOutput,
  modelsRemoveInput,
  modelsRemoveOutput,
  providerDraft,
  providerId,
  providerRecord
} from '../domain/provider'
import {
  applicationsAnswersOutput,
  applicationsBoundsInput,
  applicationsBoundsOutput,
  applicationsCloseInput,
  applicationsDecideInput,
  applicationsFillInput,
  applicationsListInput,
  applicationsListOutput,
  applicationsMapInput,
  applicationsMarkAppliedInput,
  applicationsOpenInput,
  applicationsSessionInput,
  applicationSessionView,
  applicationAnswerDeleteInput,
  applicationAnswerDeleteOutput,
  applicationAnswerSaveInput,
  applicationAnswerSaveOutput
} from './applications'
import {
  tailoringApplyInput,
  tailoringApplyOutput,
  tailoringCoverLetterInput,
  tailoringDecideInput,
  tailoringExportInput,
  tailoringExportOutput,
  tailoringProposeInput,
  tailoringQueueInput,
  tailoringQueueOutput,
  tailoringSessionInput,
  tailoringSessionView
} from './tailoring'

/**
 * The single source of truth for every channel the app exposes.
 *
 * Rules:
 *  - every channel declares an input schema and an output schema
 *  - the main process validates both directions
 *  - the preload bridge exposes explicit methods, never a generic invoke
 *  - adding a channel without adding it here is a type error
 */

export const pingInput = z.object({ message: z.string().min(1).max(200) }).strict()
export const pingOutput = z.object({
  reply: z.string(),
  runtime: z.string(),
  receivedAt: z.string()
})

export const emptyInput = z.object({}).strict()

export const migrationRecord = z.object({
  id: z.string(),
  checksum: z.string(),
  appliedAt: z.string()
})

export const keychainMode = z.enum(['keychain', 'dev-fallback', 'unavailable'])

export const appInfoOutput = z.object({
  name: z.string(),
  version: z.string(),
  electron: z.string(),
  chrome: z.string(),
  node: z.string(),
  v8: z.string(),
  platform: z.string(),
  arch: z.string(),
  databasePath: z.string(),
  databaseBytes: z.number().int().nonnegative(),
  databaseBootMs: z.number().int().nonnegative(),
  migrations: z.array(migrationRecord),
  keychainMode
})

export const settingsGetInput = z.object({ key: z.string().min(1).max(160) }).strict()
export const settingsGetOutput = z.object({
  key: z.string(),
  value: z.unknown().nullable()
})

export const settingsSetInput = z
  .object({ key: z.string().min(1).max(160), value: z.unknown() })
  .strict()
export const settingsSetOutput = z.object({
  key: z.string(),
  updatedAt: z.string()
})

export const vaultInfoOutput = z.object({ mode: keychainMode })

export const secretsListOutput = z.object({ secrets: z.array(secretSummary) })

export const secretsDeleteInput = z
  .object({ provider: secretProvider, label: secretLabel })
  .strict()
export const secretsDeleteOutput = z.object({ deleted: z.boolean() })

export const providersListOutput = z.object({ providers: z.array(providerRecord) })

export const providersDeleteInput = z.object({ id: providerId }).strict()
export const providersDeleteOutput = z.object({ deleted: z.boolean() })

export const modelsListInput = z.object({ providerId: providerId.optional() }).strict()
export const modelsListOutput = z.object({ models: z.array(modelEntry) })

export const modelsRefreshInput = z.object({ providerId }).strict()
export const modelsProbeInput = z
  .object({ providerId, modelId: z.string().min(1).max(200) })
  .strict()

export const assignmentsListOutput = z.object({ assignments: z.array(assignmentRecord) })

export const assignmentsSetInput = z
  .object({ role: agentRole, providerId: z.string().min(1), modelId: z.string().min(1) })
  .strict()

export const assignmentsClearInput = z.object({ role: agentRole }).strict()
export const assignmentsClearOutput = z.object({ cleared: z.boolean() })

export const profileGetOutput = z.object({ profile: profile.nullable() })
export const profileSaveInput = profileDraft
export const profileSaveOutput = profile

export const resumePickOutput = z.object({ preview: resumePreview.nullable() })

export const resumeCommitInput = z
  .object({
    name: z.string().min(1).max(120),
    sourceFormat: z.enum(['pdf', 'docx']),
    sourcePath: z.string().min(1).max(4096),
    blocks: z.array(resumeDraftBlock).min(1).max(2000)
  })
  .strict()

export const resumeCommitOutput = z.object({
  variant: resumeVariant,
  blocks: z.array(resumeBlock)
})

export const resumeVariantSummary = resumeVariant.extend({
  blockCount: z.number().int().nonnegative()
})

export const resumeListOutput = z.object({ variants: z.array(resumeVariantSummary) })
export const resumeGetInput = z.object({ id: uuid }).strict()
export const resumeGetOutput = z.object({ variant: resumeVariant, blocks: z.array(resumeBlock) })
export const resumeDeleteInput = z.object({ id: uuid }).strict()
export const resumeDeleteOutput = z.object({ deleted: z.boolean() })
export const resumeSetDefaultInput = z.object({ id: uuid }).strict()

export const queryTarget = z
  .object({
    source: sourceId,
    slug: z.string().min(1).optional(),
    titles: z.array(z.string()).min(1),
    titleMode,
    countryCode: z.string().length(2).optional(),
    limit: z.number().int().positive(),
    query: z.string().min(1).optional()
  })
  .strict()

export const planEstimate = z
  .object({
    targets: z.number().int().nonnegative(),
    sources: z.number().int().nonnegative(),
    maxPostings: z.number().int().nonnegative(),
    needsConfirmation: z.boolean(),
    notes: z.array(z.string())
  })
  .strict()

export const boardSlugInput = z
  .object({ source: sourceId, slug: z.string().trim().min(1).max(200) })
  .strict()

export const searchCompileInput = z
  .object({
    plan: searchPlan,
    boards: z.array(boardSlugInput).max(100).optional()
  })
  .strict()
export const searchCompileOutput = z
  .object({ targets: z.array(queryTarget), estimate: planEstimate })
  .strict()

export const savedSearchRecord = z
  .object({
    id: uuid,
    name: z.string(),
    plan: searchPlan,
    scheduleCron: z.string().nullable(),
    enabled: z.boolean(),
    lastRunAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict()

export const searchesListOutput = z.object({ searches: z.array(savedSearchRecord) })
export const searchesSaveInput = z
  .object({
    id: uuid.optional(),
    name: z.string().trim().min(1).max(120),
    plan: searchPlan,
    scheduleCron: z.string().min(1).max(120).nullable().optional(),
    enabled: z.boolean().optional()
  })
  .strict()
export const searchesDeleteInput = z.object({ id: uuid }).strict()
export const searchesDeleteOutput = z.object({ deleted: z.boolean() })

export const searchRunStatus = z.enum(['running', 'ok', 'partial', 'failed'])

export const searchRunRecord = z
  .object({
    id: uuid,
    savedSearchId: uuid.nullable(),
    plan: searchPlan,
    trigger: z.enum(['manual', 'schedule']),
    status: searchRunStatus,
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    foundCount: z.number().int().nonnegative(),
    newCount: z.number().int().nonnegative(),
    error: z.string().nullable()
  })
  .strict()

export const sourceHealthRecord = z
  .object({
    id: sourceId,
    state: z.enum(['ok', 'degraded']),
    lastError: z.string().nullable(),
    changedAt: z.string().nullable()
  })
  .strict()

export const discoverySummary = z
  .object({
    found: z.number().int().nonnegative(),
    duplicates: z.number().int().nonnegative(),
    kept: z.number().int().nonnegative(),
    newJobs: z.number().int().nonnegative(),
    enriched: z.number().int().nonnegative(),
    failedEnrichments: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
    rejected: z
      .object({
        title: z.number().int().nonnegative(),
        date: z.number().int().nonnegative(),
        location: z.number().int().nonnegative(),
        remote: z.number().int().nonnegative()
      })
      .strict(),
    warnings: z.array(z.string())
  })
  .strict()

export const searchRunInput = z
  .object({
    plan: searchPlan,
    savedSearchId: uuid.nullable().optional(),
    boards: z.array(boardSlugInput).max(100).optional()
  })
  .strict()

export const searchRunOutput = z
  .object({
    run: searchRunRecord,
    result: discoverySummary,
    health: z.array(sourceHealthRecord)
  })
  .strict()

export const jobsListInput = z
  .object({
    limit: z.number().int().min(1).max(200).default(50),
    source: sourceId.optional(),
    query: z.string().trim().min(1).max(200).optional(),
    matchState: z.enum(['all', 'scored', 'unscored']).default('all'),
    minScore: z.number().int().min(0).max(100).optional(),
    maxScore: z.number().int().min(0).max(100).optional(),
    sort: z.enum(['recent', 'score']).default('recent')
  })
  .strict()

export const jobListItem = z
  .object({
    posting: jobPosting,
    match: jobMatch.nullable()
  })
  .strict()

export const jobsListOutput = z
  .object({
    jobs: z.array(jobListItem),
    total: z.number().int().nonnegative(),
    scored: z.number().int().nonnegative(),
    threshold: z.number().int().min(0).max(100),
    profileHash: z.string().nullable()
  })
  .strict()

export const screeningRunInput = z
  .object({
    limit: z.number().int().min(1).max(100).default(25),
    threshold: z.number().int().min(0).max(100).optional(),
    jobIds: z.array(uuid).max(100).optional()
  })
  .strict()

export const screeningSummary = z
  .object({
    profileHash: z.string(),
    threshold: z.number().int().min(0).max(100),
    considered: z.number().int().nonnegative(),
    screened: z.number().int().nonnegative(),
    model: z.number().int().nonnegative(),
    heuristic: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    queued: z.number().int().nonnegative(),
    promptTokens: z.number().int().nonnegative(),
    completionTokens: z.number().int().nonnegative(),
    warnings: z.array(z.string())
  })
  .strict()

export const screeningRunOutput = z
  .object({
    summary: screeningSummary,
    matches: z.array(jobMatch)
  })
  .strict()

export const ipcContract = {
  'app:ping': { input: pingInput, output: pingOutput },
  'app:info': { input: emptyInput, output: appInfoOutput },
  'settings:get': { input: settingsGetInput, output: settingsGetOutput },
  'settings:set': { input: settingsSetInput, output: settingsSetOutput },
  'vault:info': { input: emptyInput, output: vaultInfoOutput },
  'secrets:list': { input: emptyInput, output: secretsListOutput },
  'secrets:write': { input: secretWrite, output: secretSummary },
  'secrets:delete': { input: secretsDeleteInput, output: secretsDeleteOutput },
  'providers:list': { input: emptyInput, output: providersListOutput },
  'providers:save': { input: providerDraft, output: providerRecord },
  'providers:delete': { input: providersDeleteInput, output: providersDeleteOutput },
  'models:list': { input: modelsListInput, output: modelsListOutput },
  'models:refresh': { input: modelsRefreshInput, output: modelsRefreshOutput },
  'models:probe': { input: modelsProbeInput, output: modelEntry },
  'models:declare': { input: modelsDeclareInput, output: modelsDeclareOutput },
  'models:remove': { input: modelsRemoveInput, output: modelsRemoveOutput },
  'assignments:list': { input: emptyInput, output: assignmentsListOutput },
  'assignments:set': { input: assignmentsSetInput, output: assignmentRecord },
  'assignments:clear': { input: assignmentsClearInput, output: assignmentsClearOutput },
  'profile:get': { input: emptyInput, output: profileGetOutput },
  'profile:save': { input: profileSaveInput, output: profileSaveOutput },
  'resume:pick': { input: emptyInput, output: resumePickOutput },
  'resume:commit': { input: resumeCommitInput, output: resumeCommitOutput },
  'resume:list': { input: emptyInput, output: resumeListOutput },
  'resume:get': { input: resumeGetInput, output: resumeGetOutput },
  'resume:delete': { input: resumeDeleteInput, output: resumeDeleteOutput },
  'resume:setDefault': { input: resumeSetDefaultInput, output: resumeVariant },
  'search:compile': { input: searchCompileInput, output: searchCompileOutput },
  'search:run': { input: searchRunInput, output: searchRunOutput },
  'jobs:list': { input: jobsListInput, output: jobsListOutput },
  'screening:run': { input: screeningRunInput, output: screeningRunOutput },
  'tailoring:queue': { input: tailoringQueueInput, output: tailoringQueueOutput },
  'tailoring:propose': { input: tailoringProposeInput, output: tailoringSessionView },
  'tailoring:session': { input: tailoringSessionInput, output: tailoringSessionView },
  'tailoring:decide': { input: tailoringDecideInput, output: tailoringSessionView },
  'tailoring:apply': { input: tailoringApplyInput, output: tailoringApplyOutput },
  'tailoring:coverLetter': { input: tailoringCoverLetterInput, output: tailoringSessionView },
  'tailoring:export': { input: tailoringExportInput, output: tailoringExportOutput },
  'applications:list': { input: applicationsListInput, output: applicationsListOutput },
  'applications:open': { input: applicationsOpenInput, output: applicationSessionView },
  'applications:session': { input: applicationsSessionInput, output: applicationSessionView },
  'applications:map': { input: applicationsMapInput, output: applicationSessionView },
  'applications:decide': { input: applicationsDecideInput, output: applicationSessionView },
  'applications:fill': { input: applicationsFillInput, output: applicationSessionView },
  'applications:bounds': { input: applicationsBoundsInput, output: applicationsBoundsOutput },
  'applications:close': { input: applicationsCloseInput, output: applicationSessionView },
  'applications:markApplied': {
    input: applicationsMarkAppliedInput,
    output: applicationSessionView
  },
  'applications:answers': { input: emptyInput, output: applicationsAnswersOutput },
  'applications:answerSave': {
    input: applicationAnswerSaveInput,
    output: applicationAnswerSaveOutput
  },
  'applications:answerDelete': {
    input: applicationAnswerDeleteInput,
    output: applicationAnswerDeleteOutput
  },
  'searches:list': { input: emptyInput, output: searchesListOutput },
  'searches:save': { input: searchesSaveInput, output: savedSearchRecord },
  'searches:delete': { input: searchesDeleteInput, output: searchesDeleteOutput }
} as const satisfies Record<string, { input: z.ZodType; output: z.ZodType }>

export type IpcContract = typeof ipcContract
export type IpcChannel = keyof IpcContract
export type IpcInput<C extends IpcChannel> = z.input<IpcContract[C]['input']>
export type IpcOutput<C extends IpcChannel> = z.output<IpcContract[C]['output']>

export const IPC_CHANNELS = [
  'app:ping',
  'app:info',
  'settings:get',
  'settings:set',
  'vault:info',
  'secrets:list',
  'secrets:write',
  'secrets:delete',
  'providers:list',
  'providers:save',
  'providers:delete',
  'models:list',
  'models:refresh',
  'models:probe',
  'models:declare',
  'models:remove',
  'assignments:list',
  'assignments:set',
  'assignments:clear',
  'profile:get',
  'profile:save',
  'resume:pick',
  'resume:commit',
  'resume:list',
  'resume:get',
  'resume:delete',
  'resume:setDefault',
  'search:compile',
  'search:run',
  'jobs:list',
  'screening:run',
  'tailoring:queue',
  'tailoring:propose',
  'tailoring:session',
  'tailoring:decide',
  'tailoring:apply',
  'tailoring:coverLetter',
  'tailoring:export',
  'applications:list',
  'applications:open',
  'applications:session',
  'applications:map',
  'applications:decide',
  'applications:fill',
  'applications:bounds',
  'applications:close',
  'applications:markApplied',
  'applications:answers',
  'applications:answerSave',
  'applications:answerDelete',
  'searches:list',
  'searches:save',
  'searches:delete'
] as const satisfies readonly IpcChannel[]

export const defineIpcContract = <
  T extends Record<string, { input: z.ZodType; output: z.ZodType }>
>(
  contract: T
): T => contract

export * from './applications'
export * from './tailoring'
