import { app } from 'electron'
import { secretProvider } from '@job-ai/core'
import {
  deleteSecret,
  getSetting,
  listSecrets,
  providerExists,
  setSetting,
  writeSecret
} from '@job-ai/db'
import {
  databaseBootMs,
  databaseBytes,
  databaseFilePath,
  migrationRecords,
  requireDatabase
} from '../db'
import { getVault } from '../keychain'
import { vaultMode } from './context'
import type { Handle } from './handle'

/** App metadata, settings, vault status, and provider credentials. */
export function registerWorkspaceHandlers(handle: Handle): void {
  handle('app:ping', (input) => ({
    reply: `pong: ${input.message}`,
    runtime: `Electron ${process.versions.electron} · Node ${process.versions.node}`,
    receivedAt: new Date().toISOString()
  }))

  handle('app:info', () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron ?? 'unknown',
    chrome: process.versions.chrome ?? 'unknown',
    node: process.versions.node,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch,
    databasePath: databaseFilePath(),
    databaseBytes: databaseBytes(),
    databaseBootMs: databaseBootMs(),
    migrations: migrationRecords(),
    keychainMode: vaultMode()
  }))

  handle('settings:get', (input) => {
    const found = getSetting(requireDatabase(), input.key)
    return { key: input.key, value: found.found ? found.value : null }
  })

  handle('settings:set', (input) => {
    const updatedAt = setSetting(requireDatabase(), input.key, input.value)
    return { key: input.key, updatedAt }
  })

  handle('vault:info', () => ({ mode: vaultMode() }))

  handle('secrets:list', () => ({
    secrets: listSecrets(requireDatabase()).map((entry) => ({
      provider: secretProvider.parse(entry.provider),
      label: entry.label,
      updatedAt: entry.updatedAt
    }))
  }))

  handle('secrets:write', (input) => {
    if (!providerExists(requireDatabase(), input.provider)) {
      throw new Error(`Unknown provider "${input.provider}"`)
    }

    const sealed = getVault().sealField(input.provider, input.label, input.value)
    const updatedAt = writeSecret(
      requireDatabase(),
      {
        provider: input.provider,
        label: input.label,
        ciphertext: sealed.ciphertext,
        iv: sealed.iv,
        authTag: sealed.authTag,
        keyVersion: sealed.keyVersion
      },
      new Date().toISOString()
    )
    return { provider: input.provider, label: input.label, updatedAt }
  })

  handle('secrets:delete', (input) => ({
    deleted: deleteSecret(requireDatabase(), input.provider, input.label)
  }))
}
