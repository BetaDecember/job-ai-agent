import { contextBridge, ipcRenderer } from 'electron'
import type { IpcChannel, IpcInput, IpcOutput } from '@job-ai/core'
import type { DesktopApi } from '../shared/api'

const CHANNELS = {
  ping: 'app:ping',
  info: 'app:info',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  vaultInfo: 'vault:info',
  secretsList: 'secrets:list',
  secretsWrite: 'secrets:write',
  secretsDelete: 'secrets:delete',
  providersList: 'providers:list',
  providersSave: 'providers:save',
  providersDelete: 'providers:delete',
  modelsList: 'models:list',
  modelsRefresh: 'models:refresh',
  modelsProbe: 'models:probe',
  modelsDeclare: 'models:declare',
  modelsRemove: 'models:remove',
  assignmentsList: 'assignments:list',
  assignmentsSet: 'assignments:set',
  assignmentsClear: 'assignments:clear',
  profileGet: 'profile:get',
  profileSave: 'profile:save',
  resumePick: 'resume:pick',
  resumeCommit: 'resume:commit',
  resumeList: 'resume:list',
  resumeGet: 'resume:get',
  resumeDelete: 'resume:delete',
  resumeSetDefault: 'resume:setDefault',
  searchCompile: 'search:compile',
  searchRun: 'search:run',
  jobsList: 'jobs:list',
  screeningRun: 'screening:run',
  tailoringQueue: 'tailoring:queue',
  tailoringPropose: 'tailoring:propose',
  tailoringSession: 'tailoring:session',
  tailoringDecide: 'tailoring:decide',
  tailoringApply: 'tailoring:apply',
  tailoringCoverLetter: 'tailoring:coverLetter',
  tailoringExport: 'tailoring:export',
  applicationsList: 'applications:list',
  applicationsOpen: 'applications:open',
  applicationsSession: 'applications:session',
  applicationsMap: 'applications:map',
  applicationsDecide: 'applications:decide',
  applicationsFill: 'applications:fill',
  applicationsBounds: 'applications:bounds',
  applicationsClose: 'applications:close',
  applicationsMarkApplied: 'applications:markApplied',
  applicationsAnswers: 'applications:answers',
  applicationsAnswerSave: 'applications:answerSave',
  applicationsAnswerDelete: 'applications:answerDelete',
  searchesList: 'searches:list',
  searchesSave: 'searches:save',
  searchesDelete: 'searches:delete'
} as const satisfies Record<string, IpcChannel>

async function call<C extends IpcChannel>(channel: C, input: IpcInput<C>): Promise<IpcOutput<C>> {
  return (await ipcRenderer.invoke(channel, input)) as IpcOutput<C>
}

const api: DesktopApi = {
  app: {
    ping: (input) => call(CHANNELS.ping, input),
    info: () => call(CHANNELS.info, {})
  },
  settings: {
    get: (input) => call(CHANNELS.settingsGet, input),
    set: (input) => call(CHANNELS.settingsSet, input)
  },
  vault: {
    info: () => call(CHANNELS.vaultInfo, {})
  },
  secrets: {
    list: () => call(CHANNELS.secretsList, {}),
    write: (input) => call(CHANNELS.secretsWrite, input),
    remove: (input) => call(CHANNELS.secretsDelete, input)
  },
  providers: {
    list: () => call(CHANNELS.providersList, {}),
    save: (input) => call(CHANNELS.providersSave, input),
    remove: (input) => call(CHANNELS.providersDelete, input)
  },
  models: {
    list: (input) => call(CHANNELS.modelsList, input),
    refresh: (input) => call(CHANNELS.modelsRefresh, input),
    probe: (input) => call(CHANNELS.modelsProbe, input),
    declare: (input) => call(CHANNELS.modelsDeclare, input),
    remove: (input) => call(CHANNELS.modelsRemove, input)
  },
  assignments: {
    list: () => call(CHANNELS.assignmentsList, {}),
    set: (input) => call(CHANNELS.assignmentsSet, input),
    clear: (input) => call(CHANNELS.assignmentsClear, input)
  },
  profile: {
    get: () => call(CHANNELS.profileGet, {}),
    save: (input) => call(CHANNELS.profileSave, input)
  },
  resumes: {
    pick: () => call(CHANNELS.resumePick, {}),
    commit: (input) => call(CHANNELS.resumeCommit, input),
    list: () => call(CHANNELS.resumeList, {}),
    get: (input) => call(CHANNELS.resumeGet, input),
    remove: (input) => call(CHANNELS.resumeDelete, input),
    setDefault: (input) => call(CHANNELS.resumeSetDefault, input)
  },
  search: {
    compile: (input) => call(CHANNELS.searchCompile, input),
    run: (input) => call(CHANNELS.searchRun, input)
  },
  jobs: {
    list: (input) => call(CHANNELS.jobsList, input)
  },
  screening: {
    run: (input) => call(CHANNELS.screeningRun, input)
  },
  tailoring: {
    queue: (input) => call(CHANNELS.tailoringQueue, input),
    propose: (input) => call(CHANNELS.tailoringPropose, input),
    session: (input) => call(CHANNELS.tailoringSession, input),
    decide: (input) => call(CHANNELS.tailoringDecide, input),
    apply: (input) => call(CHANNELS.tailoringApply, input),
    coverLetter: (input) => call(CHANNELS.tailoringCoverLetter, input),
    export: (input) => call(CHANNELS.tailoringExport, input)
  },
  applications: {
    list: (input) => call(CHANNELS.applicationsList, input),
    open: (input) => call(CHANNELS.applicationsOpen, input),
    session: (input) => call(CHANNELS.applicationsSession, input),
    map: (input) => call(CHANNELS.applicationsMap, input),
    decide: (input) => call(CHANNELS.applicationsDecide, input),
    fill: (input) => call(CHANNELS.applicationsFill, input),
    bounds: (input) => call(CHANNELS.applicationsBounds, input),
    close: (input) => call(CHANNELS.applicationsClose, input),
    markApplied: (input) => call(CHANNELS.applicationsMarkApplied, input),
    answers: () => call(CHANNELS.applicationsAnswers, {}),
    answerSave: (input) => call(CHANNELS.applicationsAnswerSave, input),
    answerDelete: (input) => call(CHANNELS.applicationsAnswerDelete, input)
  },
  searches: {
    list: () => call(CHANNELS.searchesList, {}),
    save: (input) => call(CHANNELS.searchesSave, input),
    remove: (input) => call(CHANNELS.searchesDelete, input)
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('jobai', api)
}
