import { runDiscovery, runScreening } from '@job-ai/agents'
import { ConnectorHealth, createSources, HttpClient } from '@job-ai/connectors'
import { clampThreshold, compilePlan, SCREENING_THRESHOLD_SETTING, searchPlan } from '@job-ai/core'
import {
  applyScreeningResult,
  countJobsWithMatches,
  countMatches,
  createDiscoveryStore,
  createSearchRun,
  deleteSavedSearch,
  finishAgentRun,
  finishSearchRun,
  getJob,
  getMatch,
  getSavedSearch,
  getSearchRun,
  invalidateStaleMatches,
  listJobsWithMatches,
  listSavedSearches,
  listUnscoredJobs,
  recordLlmCall,
  regateQueue,
  saveSavedSearch,
  setSetting,
  startAgentRun,
  type JobMatchListOptions
} from '@job-ai/db'
import { requireDatabase } from '../db'
import {
  adzunaCredentials,
  configuredBoards,
  estimateCost,
  messageOf,
  resolveAnalyst,
  screeningContext,
  storedScreeningThreshold
} from './context'
import type { Handle } from './handle'

/** Search execution, the job list, screening, and saved searches. */
export function registerSearchHandlers(handle: Handle): void {
  handle('search:compile', (input) =>
    compilePlan(searchPlan.parse(input.plan), {
      boards: input.boards ?? configuredBoards()
    })
  )

  handle('search:run', async (input) => {
    const db = requireDatabase()
    const plan = searchPlan.parse(input.plan)

    if (input.savedSearchId && !getSavedSearch(db, input.savedSearchId)) {
      throw new Error('Saved search not found')
    }

    const now = () => new Date().toISOString()
    const run = createSearchRun(
      db,
      { savedSearchId: input.savedSearchId ?? null, plan, trigger: 'manual' },
      now()
    )
    const health = new ConnectorHealth()

    try {
      const sources = createSources(plan.sources, {
        client: new HttpClient(),
        now,
        adzuna: adzunaCredentials()
      })

      const result = await runDiscovery({
        plan,
        runId: run.id,
        sources,
        store: createDiscoveryStore(db),
        boards: input.boards ?? configuredBoards(),
        now,
        health
      })

      const status: 'ok' | 'partial' =
        result.warnings.length > 0 || result.failedEnrichments > 0 ? 'partial' : 'ok'

      finishSearchRun(
        db,
        {
          id: run.id,
          status,
          foundCount: result.found,
          newCount: result.newJobs
        },
        now()
      )

      const finished = getSearchRun(db, run.id)
      if (!finished) throw new Error('Search run disappeared while finishing')

      return {
        run: finished,
        result: {
          found: result.found,
          duplicates: result.duplicates,
          kept: result.kept,
          newJobs: result.newJobs,
          enriched: result.enriched,
          failedEnrichments: result.failedEnrichments,
          pending: result.pending,
          rejected: result.rejected,
          warnings: result.warnings
        },
        health: health.list()
      }
    } catch (cause) {
      const reason = messageOf(cause)
      finishSearchRun(
        db,
        { id: run.id, status: 'failed', foundCount: 0, newCount: 0, error: reason },
        now()
      )

      const failed = getSearchRun(db, run.id)
      if (!failed) throw cause

      return {
        run: failed,
        result: {
          found: 0,
          duplicates: 0,
          kept: 0,
          newJobs: 0,
          enriched: 0,
          failedEnrichments: 0,
          pending: 0,
          rejected: { title: 0, date: 0, location: 0, remote: 0 },
          warnings: [reason]
        },
        health: health.list()
      }
    }
  })

  handle('jobs:list', (input) => {
    const db = requireDatabase()
    const context = screeningContext()
    const options: JobMatchListOptions = {
      ...input,
      profileHash: context.profileHash
    }

    return {
      jobs: listJobsWithMatches(db, options).map((item) => ({
        posting: item.posting,
        match: item.match
      })),
      total: countJobsWithMatches(db, options),
      scored: context.profileHash ? countMatches(db, context.profileHash) : 0,
      threshold: storedScreeningThreshold(),
      profileHash: context.profileHash
    }
  })

  handle('screening:run', async (input) => {
    const db = requireDatabase()
    const context = screeningContext()
    if (!context.profile || !context.profileHash) {
      throw new Error('Save your profile before screening jobs')
    }

    const now = () => new Date().toISOString()
    const threshold =
      input.threshold !== undefined ? clampThreshold(input.threshold) : storedScreeningThreshold()
    if (input.threshold !== undefined) {
      setSetting(db, SCREENING_THRESHOLD_SETTING, threshold)
    }

    invalidateStaleMatches(db, context.profileHash)

    let jobs = input.jobIds
      ? input.jobIds.flatMap((id) => {
          const posting = getJob(db, id)
          return posting ? [posting] : []
        })
      : listUnscoredJobs(db, context.profileHash, input.limit ?? 25)

    if (input.jobIds) {
      jobs = jobs.filter((job) => getMatch(db, job.id, context.profileHash as string) === null)
    }

    if (jobs.length === 0) {
      return {
        summary: {
          profileHash: context.profileHash,
          threshold,
          considered: 0,
          screened: 0,
          model: 0,
          heuristic: 0,
          rejected: 0,
          queued: regateQueue(db, context.profileHash, threshold, now()),
          promptTokens: 0,
          completionTokens: 0,
          warnings: []
        },
        matches: []
      }
    }

    const resolution = resolveAnalyst()
    const runId = startAgentRun(
      db,
      {
        agent: 'analyst',
        input: {
          profileHash: context.profileHash,
          threshold,
          jobCount: jobs.length,
          model: resolution.analyst ? resolution.analyst.label : 'heuristic'
        }
      },
      now()
    )

    try {
      const result = await runScreening({
        profile: context.profile,
        resumeBlocks: context.resumeBlocks,
        profileHash: context.profileHash,
        jobs,
        threshold,
        analyst: resolution.analyst,
        fallbackReason: resolution.reason,
        now
      })

      for (const item of result.items) {
        applyScreeningResult(db, {
          match: item.match,
          queue: item.queue,
          now: now(),
          groundingReport: item.groundingReport
        })

        if (item.usage && resolution.providerId && resolution.modelId) {
          recordLlmCall(
            db,
            {
              agentRunId: runId,
              provider: resolution.providerId,
              model: resolution.modelId,
              promptTokens: item.usage.promptTokens,
              completionTokens: item.usage.completionTokens,
              costUsd: estimateCost(resolution.model, item.usage),
              latencyMs: item.latencyMs ?? 0,
              status: item.match.scorer === 'model' ? 'ok' : 'error'
            },
            now()
          )
        }
      }

      const summary = {
        profileHash: result.profileHash,
        threshold: result.threshold,
        considered: result.considered,
        screened: result.screened,
        model: result.model,
        heuristic: result.heuristic,
        rejected: result.rejected,
        // Re-gating keeps already-scored matches aligned with a changed threshold.
        queued: regateQueue(db, result.profileHash, result.threshold, now()),
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        warnings: result.warnings
      }

      finishAgentRun(db, { id: runId, status: 'ok', output: summary }, now())

      return {
        summary,
        matches: result.items.map((item) => item.match)
      }
    } catch (cause) {
      finishAgentRun(db, { id: runId, status: 'failed', error: messageOf(cause) }, now())
      throw cause
    }
  })

  handle('searches:list', () => ({ searches: listSavedSearches(requireDatabase()) }))

  handle('searches:save', (input) =>
    saveSavedSearch(
      requireDatabase(),
      { ...input, plan: searchPlan.parse(input.plan) },
      new Date().toISOString()
    )
  )

  handle('searches:delete', (input) => ({
    deleted: deleteSavedSearch(requireDatabase(), input.id)
  }))
}
