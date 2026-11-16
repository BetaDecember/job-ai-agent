export {
  appliedMigrations,
  checksumOf,
  migrate,
  MigrationError,
  type AppliedMigration,
  type MigrateOptions,
  type MigrateResult
} from './migrate'

export {
  closeDatabase,
  databaseSizeBytes,
  openDatabase,
  type OpenDatabaseOptions
} from './connection'

export {
  migrations,
  m001Init,
  m002Providers,
  m003ModelAssignments,
  m004Screening,
  m005Tailoring,
  m006Applications,
  type Migration
} from './migrations/index'

export {
  clearAssignment,
  getAssignment,
  listAssignments,
  setAssignment
} from './repositories/assignments'

export {
  deleteSetting,
  getSetting,
  listSettings,
  setSetting,
  type SettingLookup,
  type SettingRecord
} from './repositories/settings'

export {
  deleteSecret,
  deleteSecretsForProvider,
  listSecrets,
  readSecret,
  writeSecret,
  type SealedSecret
} from './repositories/secrets'

export {
  deleteCustomProvider,
  getProvider,
  listProviders,
  providerExists,
  upsertCustomProvider,
  type ProviderRow,
  type ProviderWrite
} from './repositories/providers'

export {
  applyDiscovery,
  countUnavailable,
  declareModels,
  deleteDeclaredModel,
  deleteModelsForProvider,
  getModelRow,
  listModels,
  upsertProbedModel,
  type DiscoveredModel,
  type ModelRow,
  type ProbedCapability
} from './repositories/models'

export { getProfile, saveProfile } from './repositories/profile'

export {
  applyScreeningResult,
  clearScreening,
  countJobsWithMatches,
  countMatches,
  enqueueTailor,
  getMatch,
  invalidateStaleMatches,
  listJobsWithMatches,
  listMatchesForJobs,
  listUnscoredJobs,
  profileHashOf,
  regateQueue,
  removeTailorQueue,
  saveMatch,
  type JobMatchListOptions,
  type JobWithMatch,
  type MatchWriteOptions,
  type ScreeningWrite
} from './repositories/matches'

export {
  finishAgentRun,
  recordLlmCall,
  startAgentRun,
  type AgentRunFinish,
  type AgentRunStart,
  type LlmCallWrite
} from './repositories/agent-runs'

export {
  createResumeVariant,
  deleteResumeVariant,
  getResumeVariant,
  listResumeBlocks,
  listResumeVariants,
  setDefaultResumeVariant,
  type ResumeBlockWrite,
  type ResumeVariantSummary,
  type ResumeVariantWrite
} from './repositories/resumes'

export {
  createTailoringSession,
  decideTailoringEdit,
  findReusableTailoringSession,
  getCoverLetterForSession,
  getTailoringSession,
  latestTailoringSession,
  linkSessionVariant,
  listTailoringQueue,
  markSessionExported,
  replaceTailoringSession,
  saveCoverLetter,
  type TailoringEditWrite,
  type TailoringSessionWrite
} from './repositories/tailoring'

export {
  createApplicationSession,
  decideApplicationField,
  deleteApplicationAnswer,
  EMPTY_APPLICATION_MAP_REPORT,
  getApplicationAnswer,
  getApplicationField,
  getApplicationRecordForJob,
  getApplicationSession,
  listApplicationAnswers,
  listApplicationAudit,
  listApplicationFields,
  listApplicationRecords,
  listApplicationSessions,
  listApplicationSessionsForJob,
  markApplicationField,
  recordApplicationAudit,
  replaceApplicationFields,
  saveApplicationAnswer,
  updateApplicationSession,
  upsertApplicationRecord,
  type ApplicationAuditWrite,
  type ApplicationFieldWrite,
  type ApplicationRecordWrite,
  type ApplicationSessionPatch,
  type ApplicationSessionWrite
} from './repositories/applications'

export {
  completeEnrichment,
  countJobs,
  countPendingEnrichments,
  createDiscoveryStore,
  createSearchRun,
  deleteSavedSearch,
  enqueueEnrichment,
  failEnrichment,
  finishSearchRun,
  getJob,
  getSavedSearch,
  getSearchRun,
  listJobs,
  listSavedSearches,
  listSearchRuns,
  pendingEnrichments,
  saveJob,
  saveSavedSearch,
  type JobListOptions,
  type SavedSearchRow,
  type SavedSearchWrite,
  type SearchRunRow,
  type SearchRunStatus
} from './repositories/discovery'
