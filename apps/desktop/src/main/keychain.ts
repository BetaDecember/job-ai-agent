import { Entry } from '@napi-rs/keyring'
import { app } from 'electron'
import { join } from 'node:path'
import { createVault, fileKeyStore, VaultError, type KeyStore, type Vault } from './vault'

const SERVICE = 'Job AI Agent'
const ACCOUNT = 'vault-master-key'

let instance: Vault | null = null

function keychainKeyStore(): KeyStore {
  const entry = new Entry(SERVICE, ACCOUNT)
  return {
    read: () => entry.getPassword(),
    write: (secret) => entry.setPassword(secret)
  }
}

function fallbackVault(): Vault {
  const path = join(app.getPath('userData'), 'vault-master.key')
  return createVault({ keyStore: fileKeyStore(path), mode: 'fallback' })
}

export function getVault(): Vault {
  if (instance) return instance

  if (!app.isPackaged) {
    instance = fallbackVault()
    return instance
  }

  try {
    instance = createVault({ keyStore: keychainKeyStore(), mode: 'keychain' })
  } catch (error) {
    console.warn(
      `[vault] keychain unavailable, using file vault: ${error instanceof VaultError ? error.message : 'unknown error'}`
    )
    instance = fallbackVault()
  }

  return instance
}
