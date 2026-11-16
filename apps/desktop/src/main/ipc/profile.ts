import { BrowserWindow } from 'electron'
import {
  deleteResumeVariant,
  getProfile,
  getResumeVariant,
  listResumeBlocks,
  listResumeVariants,
  saveProfile,
  setDefaultResumeVariant
} from '@job-ai/db'
import { requireDatabase } from '../db'
import { commitResume, pickResume, removeResumeFile } from '../resume'
import { invalidateScreening } from './context'
import type { Handle } from './handle'

/** The profile and the resume variants derived from it. */
export function registerProfileHandlers(handle: Handle): void {
  handle('profile:get', () => ({ profile: getProfile(requireDatabase()) }))

  handle('profile:save', (input) => {
    const saved = saveProfile(requireDatabase(), input, new Date().toISOString())
    invalidateScreening()
    return saved
  })

  handle('resume:pick', async () => ({
    preview: await pickResume(
      BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
    )
  }))

  handle('resume:commit', async (input) => {
    const result = await commitResume(input)
    invalidateScreening()
    return result
  })

  handle('resume:list', () => ({ variants: listResumeVariants(requireDatabase()) }))

  handle('resume:get', (input) => {
    const variant = getResumeVariant(requireDatabase(), input.id)
    if (!variant) throw new Error('Resume not found')
    return { variant, blocks: listResumeBlocks(requireDatabase(), input.id) }
  })

  handle('resume:delete', async (input) => {
    const variant = getResumeVariant(requireDatabase(), input.id)
    const deleted = deleteResumeVariant(requireDatabase(), input.id)
    if (deleted && variant) await removeResumeFile(variant.sourcePath)
    if (deleted) invalidateScreening()
    return { deleted }
  })

  handle('resume:setDefault', (input) => {
    const updated = setDefaultResumeVariant(requireDatabase(), input.id, new Date().toISOString())
    if (!updated) throw new Error('Resume not found')
    invalidateScreening()
    return updated
  })
}
