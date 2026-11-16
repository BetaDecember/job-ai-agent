import { getProvider, readSecret, type ProviderRow } from '@job-ai/db'
import type { ProviderCredential, ProviderEndpoint } from '@job-ai/llm'
import { requireDatabase } from './db'
import { getVault } from './keychain'

export function endpointFor(row: ProviderRow): ProviderEndpoint {
  return {
    id: row.id,
    baseUrl: row.baseUrl,
    authStyle: row.authStyle,
    headerName: row.headerName,
    modelsPath: row.modelsPath
  }
}

export function credentialFor(row: ProviderRow): ProviderCredential {
  if (row.authStyle === 'none') return { apiKey: null }

  const stored = readSecret(requireDatabase(), row.id, 'api_key')
  if (!stored) return { apiKey: null }

  return {
    apiKey: getVault().openField(row.id, 'api_key', {
      ciphertext: stored.ciphertext,
      iv: stored.iv,
      authTag: stored.authTag,
      keyVersion: stored.keyVersion
    })
  }
}

export function requireProvider(id: string): ProviderRow {
  const row = getProvider(requireDatabase(), id)
  if (!row) throw new Error(`Unknown provider "${id}"`)
  return row
}
