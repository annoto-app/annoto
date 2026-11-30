import { argon2id } from 'hash-wasm'
import type { KdfParams, Keyring } from './protocol'

export type { KdfParams, Keyring }

// Vault cryptography. WebCrypto + Argon2id only. Never log keys or plaintext.

export const DEFAULT_KDF: KdfParams = { alg: 'argon2id', memoryKiB: 65536, iterations: 3, parallelism: 1 }
export const MIN_PASSPHRASE = 12

export interface VaultKeys {
  enc: CryptoKey
  id: CryptoKey
}
export interface RowPayload {
  tbl: string
  pk: string
  op: 'upsert' | 'delete'
  row: Record<string, unknown> | null
  /** The schema epoch of the device that sealed it (spec §8, schemaVersion.ts). */
  epoch: number
  /** On a delete made by a cascade: the parent row whose delete caused it (R18). */
  cascadeOf?: { tbl: string; pk: string }
}

export class WrongSecretError extends Error {
  constructor() {
    super('Wrong passphrase or recovery key')
    this.name = 'WrongSecretError'
  }
}
export class DamagedRowError extends Error {
  constructor() {
    super('Row failed authentication')
    this.name = 'DamagedRowError'
  }
}

export class DamagedKeyringError extends Error {
  constructor() {
    super('Keyring is damaged or not a valid Annoto keyring')
    this.name = 'DamagedKeyringError'
  }
}

const AAD_KEYRING = 'annoto/keyring/v1'
const AAD_RECOVERY = 'annoto/keyring-recovery/v1'
const INFO_ENC = 'annoto/row-enc/v1'
const INFO_ID = 'annoto/row-id/v1'
const ROW_VERSION = 'v1'
const NONCE_BYTES = 12
const DK_BYTES = 32
const SALT_BYTES = 16
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const subtle = (): SubtleCrypto => globalThis.crypto.subtle
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)
const random = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n))

export function toB64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}
export function fromB64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}
const toB64Url = (bytes: Uint8Array): string =>
  toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function toBase32(bytes: Uint8Array): string {
  let out = ''
  let acc = 0
  let bits = 0
  for (const b of bytes) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31]
      bits -= 5
    }
    acc &= (1 << bits) - 1
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31]
  return out
}
function fromBase32(text: string): Uint8Array | null {
  const bytes: number[] = []
  let acc = 0
  let bits = 0
  for (const ch of text) {
    const v = B32.indexOf(ch)
    if (v < 0) return null
    acc = (acc << 5) | v
    bits += 5
    if (bits >= 8) {
      bytes.push((acc >>> (bits - 8)) & 255)
      bits -= 8
    }
    acc &= (1 << bits) - 1
  }
  return Uint8Array.from(bytes)
}
const formatRecoveryKey = (bytes: Uint8Array): string => toBase32(bytes).match(/.{1,4}/g)!.join('-')

async function deriveKek(passphrase: string, salt: Uint8Array, kdf: KdfParams): Promise<CryptoKey> {
  const raw = await argon2id({
    password: passphrase,
    salt,
    memorySize: kdf.memoryKiB,
    iterations: kdf.iterations,
    parallelism: kdf.parallelism,
    hashLength: 32,
    outputType: 'binary',
  })
  return aesKey(raw)
}
const aesKey = (raw: Uint8Array): Promise<CryptoKey> =>
  subtle().importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])

async function seal(key: CryptoKey, data: Uint8Array, aad: string): Promise<Uint8Array> {
  const nonce = random(NONCE_BYTES)
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource, additionalData: utf8(aad) as BufferSource },
    key,
    data as BufferSource,
  )
  const out = new Uint8Array(NONCE_BYTES + ct.byteLength)
  out.set(nonce)
  out.set(new Uint8Array(ct), NONCE_BYTES)
  return out
}
/** Returns null when authentication fails (or the input is too short to be valid). */
async function open(key: CryptoKey, sealed: Uint8Array, aad: string): Promise<Uint8Array | null> {
  if (sealed.length < NONCE_BYTES + 16) return null
  try {
    const pt = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: sealed.slice(0, NONCE_BYTES) as BufferSource,
        additionalData: utf8(aad) as BufferSource,
      },
      key,
      sealed.slice(NONCE_BYTES) as BufferSource,
    )
    return new Uint8Array(pt)
  } catch {
    return null
  }
}

/** HKDF with a fixed empty salt: the data key is already uniformly random. */
async function deriveVaultKeys(dk: Uint8Array): Promise<VaultKeys> {
  const base = await subtle().importKey('raw', dk as BufferSource, 'HKDF', false, ['deriveKey'])
  const hkdf = (info: string) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: new Uint8Array(0) as BufferSource,
    info: utf8(info) as BufferSource,
  })
  const enc = await subtle().deriveKey(hkdf(INFO_ENC), base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  const id = await subtle().deriveKey(hkdf(INFO_ID), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, [
    'sign',
  ])
  return { enc, id }
}

async function unwrapDk(key: CryptoKey, wrapped: string, aad: string): Promise<Uint8Array> {
  let sealed: Uint8Array
  try {
    sealed = fromB64(wrapped)
  } catch {
    throw new WrongSecretError()
  }
  const dk = await open(key, sealed, aad)
  if (!dk || dk.length !== DK_BYTES) throw new WrongSecretError()
  return dk
}

async function unwrapWithPassphrase(keyring: Keyring, passphrase: string): Promise<Uint8Array> {
  const kek = await deriveKek(passphrase, fromB64(keyring.salt), keyring.kdf)
  return unwrapDk(kek, keyring.wrappedDk, AAD_KEYRING)
}

/** NFC-normalize so the same text typed on different platforms derives the same key. */
const normalizePassphrase = (passphrase: string): string => passphrase.normalize('NFC')

/** The length the 12-character rule counts: code points after NFC, so the UI and createVaultKeys agree. */
export const passphraseLength = (passphrase: string): number => [...normalizePassphrase(passphrase)].length
/** Whether two typed passphrases are the same once normalized. */
export const samePassphrase = (a: string, b: string): boolean => normalizePassphrase(a) === normalizePassphrase(b)

function assertPassphrase(normalized: string): void {
  if ([...normalized].length < MIN_PASSPHRASE) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE} characters`)
  }
}

const MIN_MEMORY_KIB = 8
// 256 MiB: four times DEFAULT_KDF, and still within reach of a phone's memory.
const MAX_MEMORY_KIB = 262144
const MAX_ITERATIONS = 16
const WRAPPED_DK_BYTES = NONCE_BYTES + DK_BYTES + 16

const isIntIn = (v: unknown, min: number, max: number): boolean =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

function decodedLength(text: unknown): number {
  if (typeof text !== 'string') throw new DamagedKeyringError()
  try {
    return fromB64(text).length
  } catch {
    throw new DamagedKeyringError()
  }
}

/** The KDF parameters a keyring may carry: unlock refuses any others, so a vault is never created with them. */
const isValidKdf = (kdf: KdfParams | undefined): boolean =>
  kdf?.alg === 'argon2id' &&
  kdf.parallelism === 1 &&
  isIntIn(kdf.memoryKiB, MIN_MEMORY_KIB, MAX_MEMORY_KIB) &&
  isIntIn(kdf.iterations, 1, MAX_ITERATIONS)

/** The keyring comes from the server: check it before it reaches Argon2 or the decoders. */
function assertKeyring(keyring: Keyring): void {
  const valid =
    typeof keyring?.vaultId === 'string' &&
    keyring.vaultId.length > 0 &&
    isValidKdf(keyring.kdf) &&
    decodedLength(keyring.salt) === SALT_BYTES &&
    decodedLength(keyring.wrappedDk) === WRAPPED_DK_BYTES &&
    decodedLength(keyring.wrappedDkRecovery) === WRAPPED_DK_BYTES
  if (!valid) throw new DamagedKeyringError()
}

export async function createVaultKeys(
  passphrase: string,
  kdf: KdfParams = DEFAULT_KDF,
): Promise<{ keyring: Keyring; recoveryKey: string; keys: VaultKeys }> {
  if (!isValidKdf(kdf)) throw new RangeError('Unsupported key derivation parameters')
  const pass = normalizePassphrase(passphrase)
  assertPassphrase(pass)
  const dk = random(DK_BYTES)
  const salt = random(SALT_BYTES)
  const recoveryBytes = random(DK_BYTES)
  const kek = await deriveKek(pass, salt, kdf)
  const keyring: Keyring = {
    vaultId: globalThis.crypto.randomUUID(),
    kdf,
    salt: toB64(salt),
    wrappedDk: toB64(await seal(kek, dk, AAD_KEYRING)),
    wrappedDkRecovery: toB64(await seal(await aesKey(recoveryBytes), dk, AAD_RECOVERY)),
  }
  const keys = await deriveVaultKeys(dk)
  dk.fill(0)
  const recoveryKey = formatRecoveryKey(recoveryBytes)
  recoveryBytes.fill(0)
  return { keyring, recoveryKey, keys }
}

export async function unlock(keyring: Keyring, passphrase: string): Promise<VaultKeys> {
  assertKeyring(keyring)
  const dk = await unwrapWithPassphrase(keyring, normalizePassphrase(passphrase))
  const keys = await deriveVaultKeys(dk)
  dk.fill(0)
  return keys
}

export async function unlockWithRecovery(keyring: Keyring, recoveryKey: string): Promise<VaultKeys> {
  assertKeyring(keyring)
  const bytes = fromBase32(recoveryKey.toUpperCase().replace(/[\s-]/g, ''))
  if (!bytes || bytes.length !== DK_BYTES) throw new WrongSecretError()
  const dk = await unwrapDk(await aesKey(bytes), keyring.wrappedDkRecovery, AAD_RECOVERY)
  bytes.fill(0)
  const keys = await deriveVaultKeys(dk)
  dk.fill(0)
  return keys
}

export async function changePassphrase(
  keyring: Keyring,
  oldPassphrase: string,
  nextPassphrase: string,
): Promise<Keyring> {
  assertKeyring(keyring)
  const next = normalizePassphrase(nextPassphrase)
  assertPassphrase(next)
  const dk = await unwrapWithPassphrase(keyring, normalizePassphrase(oldPassphrase))
  const salt = random(SALT_BYTES)
  const kek = await deriveKek(next, salt, keyring.kdf)
  const wrappedDk = toB64(await seal(kek, dk, AAD_KEYRING))
  dk.fill(0)
  return { ...keyring, salt: toB64(salt), wrappedDk }
}

export async function rowId(keys: VaultKeys, tbl: string, pk: string): Promise<string> {
  const t = utf8(tbl)
  const p = utf8(pk)
  const msg = new Uint8Array(t.length + 1 + p.length)
  msg.set(t)
  msg.set(p, t.length + 1)
  return toB64Url(new Uint8Array(await subtle().sign('HMAC', keys.id, msg as BufferSource)))
}

export async function sealRow(keys: VaultKeys, id: string, payload: RowPayload): Promise<Uint8Array> {
  return seal(keys.enc, utf8(JSON.stringify(payload)), id + ROW_VERSION)
}

export async function openRow(keys: VaultKeys, id: string, sealed: Uint8Array): Promise<RowPayload> {
  const plain = await open(keys.enc, sealed, id + ROW_VERSION)
  if (!plain) throw new DamagedRowError()
  try {
    return JSON.parse(new TextDecoder().decode(plain)) as RowPayload
  } catch {
    throw new DamagedRowError()
  }
}
