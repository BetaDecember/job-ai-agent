import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMasterKey,
  createVault,
  decodeMasterKey,
  encodeMasterKey,
  fileKeyStore,
  open,
  seal,
  VaultError,
  type KeyStore
} from './vault'

function memoryKeyStore(initial: string | null = null): KeyStore & { value: string | null } {
  const store = {
    value: initial,
    read: () => store.value,
    write: (secret: string) => {
      store.value = secret
    }
  }
  return store
}

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('master key encoding', () => {
  it('round-trips a 32-byte key', () => {
    const key = createMasterKey()
    expect(decodeMasterKey(encodeMasterKey(key)).equals(key)).toBe(true)
  })

  it('rejects keys of the wrong length', () => {
    expect(() => encodeMasterKey(Buffer.alloc(16))).toThrow(VaultError)
    expect(() => decodeMasterKey(Buffer.alloc(16).toString('base64'))).toThrow(VaultError)
  })
})

describe('sealing', () => {
  it('round-trips a plaintext field', () => {
    const key = createMasterKey()
    const sealed = seal(key, 'nvapi-secret', 'nvidia-nim\u0000api_key')
    expect(sealed.ciphertext).not.toContain('nvapi')
    expect(sealed.keyVersion).toBe(1)
    expect(open(key, sealed, 'nvidia-nim\u0000api_key')).toBe('nvapi-secret')
  })

  it('produces a fresh IV per call', () => {
    const key = createMasterKey()
    const first = seal(key, 'same', 'ctx')
    const second = seal(key, 'same', 'ctx')
    expect(first.iv).not.toBe(second.iv)
    expect(first.ciphertext).not.toBe(second.ciphertext)
  })

  it('rejects a tampered ciphertext', () => {
    const key = createMasterKey()
    const sealed = seal(key, 'value', 'ctx')
    const bytes = Buffer.from(sealed.ciphertext, 'base64')
    bytes[0] = (bytes[0] ?? 0) ^ 0xff
    expect(() => open(key, { ...sealed, ciphertext: bytes.toString('base64') }, 'ctx')).toThrow(
      VaultError
    )
  })

  it('rejects a tampered auth tag', () => {
    const key = createMasterKey()
    const sealed = seal(key, 'value', 'ctx')
    const tag = Buffer.from(sealed.authTag, 'base64')
    tag[0] = (tag[0] ?? 0) ^ 0xff
    expect(() => open(key, { ...sealed, authTag: tag.toString('base64') }, 'ctx')).toThrow(
      VaultError
    )
  })

  it('rejects a different context', () => {
    const key = createMasterKey()
    const sealed = seal(key, 'value', 'nvidia-nim\u0000api_key')
    expect(() => open(key, sealed, 'openrouter\u0000api_key')).toThrow(VaultError)
  })

  it('rejects a different master key', () => {
    const sealed = seal(createMasterKey(), 'value', 'ctx')
    expect(() => open(createMasterKey(), sealed, 'ctx')).toThrow(VaultError)
  })
})

describe('vault', () => {
  it('persists one master key across instances', () => {
    const store = memoryKeyStore()
    const first = createVault({ keyStore: store, mode: 'fallback' })
    const sealed = first.sealField('openrouter', 'api_key', 'sk-or-test')
    const second = createVault({ keyStore: store, mode: 'fallback' })
    expect(second.openField('openrouter', 'api_key', sealed)).toBe('sk-or-test')
  })

  it('binds a secret to its provider and label', () => {
    const vault = createVault({ keyStore: memoryKeyStore(), mode: 'fallback' })
    const sealed = vault.sealField('openrouter', 'api_key', 'sk-or-test')
    expect(() => vault.openField('openrouter', 'app_id', sealed)).toThrow(VaultError)
  })
})

describe('file key store', () => {
  it('creates the key file with owner-only permissions', () => {
    const directory = mkdtempSync(join(tmpdir(), 'jobai-vault-'))
    temporaryDirectories.push(directory)
    const path = join(directory, 'nested', 'vault-master.key')
    const store = fileKeyStore(path)

    expect(store.read()).toBeNull()
    store.write(encodeMasterKey(createMasterKey()))

    expect(store.read()).not.toBeNull()
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600)
    }
  })
})
