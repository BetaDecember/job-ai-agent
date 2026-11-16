import type { IpcInput, IpcOutput } from '@job-ai/core'

/**
 * The complete bridge surface. Preload must implement this exactly, and the
 * renderer only ever sees this shape.
 */
export interface DesktopApi {
  app: {
    ping(input: IpcInput<'app:ping'>): Promise<IpcOutput<'app:ping'>>
    info(): Promise<IpcOutput<'app:info'>>
  }
  settings: {
    get(input: IpcInput<'settings:get'>): Promise<IpcOutput<'settings:get'>>
    set(input: IpcInput<'settings:set'>): Promise<IpcOutput<'settings:set'>>
  }
  vault: {
    info(): Promise<IpcOutput<'vault:info'>>
  }
  secrets: {
    list(): Promise<IpcOutput<'secrets:list'>>
    write(input: IpcInput<'secrets:write'>): Promise<IpcOutput<'secrets:write'>>
    remove(input: IpcInput<'secrets:delete'>): Promise<IpcOutput<'secrets:delete'>>
  }
  providers: {
    list(): Promise<IpcOutput<'providers:list'>>
    save(input: IpcInput<'providers:save'>): Promise<IpcOutput<'providers:save'>>
    remove(input: IpcInput<'providers:delete'>): Promise<IpcOutput<'providers:delete'>>
  }
  models: {
    list(input: IpcInput<'models:list'>): Promise<IpcOutput<'models:list'>>
    refresh(input: IpcInput<'models:refresh'>): Promise<IpcOutput<'models:refresh'>>
    probe(input: IpcInput<'models:probe'>): Promise<IpcOutput<'models:probe'>>
    declare(input: IpcInput<'models:declare'>): Promise<IpcOutput<'models:declare'>>
    remove(input: IpcInput<'models:remove'>): Promise<IpcOutput<'models:remove'>>
  }
  assignments: {
    list(): Promise<IpcOutput<'assignments:list'>>
    set(input: IpcInput<'assignments:set'>): Promise<IpcOutput<'assignments:set'>>
    clear(input: IpcInput<'assignments:clear'>): Promise<IpcOutput<'assignments:clear'>>
  }
  profile: {
    get(): Promise<IpcOutput<'profile:get'>>
    save(input: IpcInput<'profile:save'>): Promise<IpcOutput<'profile:save'>>
  }
  resumes: {
    pick(): Promise<IpcOutput<'resume:pick'>>
    commit(input: IpcInput<'resume:commit'>): Promise<IpcOutput<'resume:commit'>>
    list(): Promise<IpcOutput<'resume:list'>>
    get(input: IpcInput<'resume:get'>): Promise<IpcOutput<'resume:get'>>
    remove(input: IpcInput<'resume:delete'>): Promise<IpcOutput<'resume:delete'>>
    setDefault(input: IpcInput<'resume:setDefault'>): Promise<IpcOutput<'resume:setDefault'>>
  }
  search: {
    compile(input: IpcInput<'search:compile'>): Promise<IpcOutput<'search:compile'>>
    run(input: IpcInput<'search:run'>): Promise<IpcOutput<'search:run'>>
  }
  jobs: {
    list(input: IpcInput<'jobs:list'>): Promise<IpcOutput<'jobs:list'>>
  }
  screening: {
    run(input: IpcInput<'screening:run'>): Promise<IpcOutput<'screening:run'>>
  }
  tailoring: {
    queue(input: IpcInput<'tailoring:queue'>): Promise<IpcOutput<'tailoring:queue'>>
    propose(input: IpcInput<'tailoring:propose'>): Promise<IpcOutput<'tailoring:propose'>>
    session(input: IpcInput<'tailoring:session'>): Promise<IpcOutput<'tailoring:session'>>
    decide(input: IpcInput<'tailoring:decide'>): Promise<IpcOutput<'tailoring:decide'>>
    apply(input: IpcInput<'tailoring:apply'>): Promise<IpcOutput<'tailoring:apply'>>
    coverLetter(
      input: IpcInput<'tailoring:coverLetter'>
    ): Promise<IpcOutput<'tailoring:coverLetter'>>
    export(input: IpcInput<'tailoring:export'>): Promise<IpcOutput<'tailoring:export'>>
  }
  applications: {
    list(input: IpcInput<'applications:list'>): Promise<IpcOutput<'applications:list'>>
    open(input: IpcInput<'applications:open'>): Promise<IpcOutput<'applications:open'>>
    session(input: IpcInput<'applications:session'>): Promise<IpcOutput<'applications:session'>>
    map(input: IpcInput<'applications:map'>): Promise<IpcOutput<'applications:map'>>
    decide(input: IpcInput<'applications:decide'>): Promise<IpcOutput<'applications:decide'>>
    fill(input: IpcInput<'applications:fill'>): Promise<IpcOutput<'applications:fill'>>
    bounds(input: IpcInput<'applications:bounds'>): Promise<IpcOutput<'applications:bounds'>>
    close(input: IpcInput<'applications:close'>): Promise<IpcOutput<'applications:close'>>
    markApplied(
      input: IpcInput<'applications:markApplied'>
    ): Promise<IpcOutput<'applications:markApplied'>>
    answers(): Promise<IpcOutput<'applications:answers'>>
    answerSave(
      input: IpcInput<'applications:answerSave'>
    ): Promise<IpcOutput<'applications:answerSave'>>
    answerDelete(
      input: IpcInput<'applications:answerDelete'>
    ): Promise<IpcOutput<'applications:answerDelete'>>
  }
  searches: {
    list(): Promise<IpcOutput<'searches:list'>>
    save(input: IpcInput<'searches:save'>): Promise<IpcOutput<'searches:save'>>
    remove(input: IpcInput<'searches:delete'>): Promise<IpcOutput<'searches:delete'>>
  }
}

declare global {
  interface Window {
    jobai: DesktopApi
  }
}
