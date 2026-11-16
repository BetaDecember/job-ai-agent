import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname } from 'node:path'

const ALGORITHM = 'aes-256-gcm'
const MASTER_KEY_BYTES = 32
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16
const KEY_VERSION = 1

export class VaultError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VaultError'
  }
}

export interface KeyStore {
  read(): string | null
  write(secret: string): void
}

export interface SealedValue {
  ciphertext: string
  iv: string
  authTag: string
  keyVersion: number
}

export function createMasterKey(): Buffer {
  return randomBytes(MASTER_KEY_BYTES)
}

export function encodeMasterKey(key: Buffer): string {
  if (key.length !== MASTER_KEY_BYTES) {
    throw new VaultError('Master key must be 32 bytes')
  }
  return key.toString('base64')
}

export function decodeMasterKey(encoded: string): Buffer {
  let key: Buffer
  try {
    key = Buffer.from(encoded, 'base64')
  } catch {
    throw new VaultError('Master key is not valid base64')
  }
  if (key.length !== MASTER_KEY_BYTES) {
    throw new VaultError('Master key must be 32 bytes')
  }
  return key
}

function additionalData(context: string, keyVersion: number): Buffer {
  return Buffer.from(`${context}\u0000v${keyVersion}`, 'utf8')
}

export function seal(masterKey: Buffer, plaintext: string, context: string): SealedValue {
  if (masterKey.length !== MASTER_KEY_BYTES) {
    throw new VaultError('Master key must be 32 bytes')
  }

  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGORITHM, masterKey, iv, { authTagLength: AUTH_TAG_BYTES })
  cipher.setAAD(additionalData(context, KEY_VERSION))

  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion: KEY_VERSION
  }
}

export function open(masterKey: Buffer, sealed: SealedValue, context: string): string {
  if (masterKey.length !== MASTER_KEY_BYTES) {
    throw new VaultError('Master key must be 32 bytes')
  }

  const iv = Buffer.from(sealed.iv, 'base64')
  const authTag = Buffer.from(sealed.authTag, 'base64')

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new VaultError('Secret is malformed')
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, masterKey, iv, { authTagLength: AUTH_TAG_BYTES })
    decipher.setAAD(additionalData(context, sealed.keyVersion))
    decipher.setAuthTag(authTag)
    return Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
      decipher.final()
    ]).toString('utf8')
  } catch {
    throw new VaultError('Secret could not be decrypted')
  }
}

export function fileKeyStore(path: string): KeyStore {
  return {
    read() {
      if (!existsSync(path)) return null
      const value = readFileSync(path, 'utf8').trim()
      return value.length > 0 ? value : null
    },
    write(secret) {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      const temporary = `${path}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
      try {
        writeFileSync(temporary, secret, { mode: 0o600, flag: 'wx' })
        renameSync(temporary, path)
      } finally {
        try {
          unlinkSync(temporary)
        } catch {
          // Renamed successfully, or never created.
        }
      }
      chmodSync(path, 0o600)
    }
  }
}

export interface Vault {
  readonly mode: 'keychain' | 'fallback'
  sealField(provider: string, label: string, plaintext: string): SealedValue
  openField(provider: string, label: string, sealed: SealedValue): string
}

export function createVault(options: { keyStore: KeyStore; mode: 'keychain' | 'fallback' }): Vault {
  const stored = options.keyStore.read()
  const masterKey = stored ? decodeMasterKey(stored) : createMasterKey()

  if (!stored) {
    options.keyStore.write(encodeMasterKey(masterKey))
  }

  const contextFor = (provider: string, label: string): string => `${provider}\u0000${label}`

  return {
    mode: options.mode,
    sealField(provider, label, plaintext) {
      return seal(masterKey, plaintext, contextFor(provider, label))
    },
    openField(provider, label, sealed) {
      return open(masterKey, sealed, contextFor(provider, label))
    }
  }
}
