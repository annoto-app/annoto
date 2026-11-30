// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_KDF,
  DamagedKeyringError,
  DamagedRowError,
  WrongSecretError,
  changePassphrase,
  createVaultKeys,
  openRow,
  rowId,
  sealRow,
  unlock,
  unlockWithRecovery,
  type Keyring,
  type KdfParams,
  type RowPayload,
} from './crypto'

const kdf: KdfParams = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 }
const PASS = 'correct horse battery'

const payload = (title: string): RowPayload => ({
  tbl: 'objects',
  pk: '["x"]',
  op: 'upsert',
  row: { title },
  epoch: 1,
})

describe('vault crypto', () => {
  it('DEFAULT_KDF matches the spec', () => {
    expect(DEFAULT_KDF).toEqual({ alg: 'argon2id', memoryKiB: 65536, iterations: 3, parallelism: 1 })
  })

  it('seals and opens a row, unicode intact', async () => {
    const { keys } = await createVaultKeys(PASS, kdf)
    const p = payload('é🙂漢 ç')
    const id = await rowId(keys, p.tbl, p.pk)
    expect(await openRow(keys, id, await sealRow(keys, id, p))).toEqual(p)
  })

  it('the same payload seals differently each time', async () => {
    const { keys } = await createVaultKeys(PASS, kdf)
    const p = payload('same')
    const id = await rowId(keys, p.tbl, p.pk)
    const a = await sealRow(keys, id, p)
    const b = await sealRow(keys, id, p)
    expect(Array.from(a)).not.toEqual(Array.from(b))
  })

  it('a wrong passphrase is refused', async () => {
    const { keyring } = await createVaultKeys(PASS, kdf)
    await expect(unlock(keyring, 'not the passphrase!!')).rejects.toBeInstanceOf(WrongSecretError)
  })

  it('a tampered or swapped ciphertext is refused', async () => {
    const { keys } = await createVaultKeys(PASS, kdf)
    const p = payload('secret')
    const id = await rowId(keys, p.tbl, p.pk)
    const sealed = await sealRow(keys, id, p)
    const flipped = sealed.slice()
    flipped[flipped.length - 1] ^= 1
    await expect(openRow(keys, id, flipped)).rejects.toBeInstanceOf(DamagedRowError)
    const otherId = await rowId(keys, 'objects', '["y"]')
    await expect(openRow(keys, otherId, sealed)).rejects.toBeInstanceOf(DamagedRowError)
    await expect(openRow(keys, id, new Uint8Array(5))).rejects.toBeInstanceOf(DamagedRowError)
  })

  it('row ids are deterministic per vault and per table', async () => {
    const { keyring } = await createVaultKeys(PASS, kdf)
    const k1 = await unlock(keyring, PASS)
    const k2 = await unlock(keyring, PASS)
    const a = await rowId(k1, 'objects', '["x"]')
    expect(a).toBe(await rowId(k2, 'objects', '["x"]'))
    expect(a).not.toBe(await rowId(k1, 'tags', '["x"]'))
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('changing the passphrase keeps the data', async () => {
    const { keyring, keys } = await createVaultKeys(PASS, kdf)
    const p = payload('kept')
    const id = await rowId(keys, p.tbl, p.pk)
    const sealed = await sealRow(keys, id, p)
    const next = await changePassphrase(keyring, PASS, 'a brand new passphrase')
    const fresh = await unlock(next, 'a brand new passphrase')
    expect(await openRow(fresh, id, sealed)).toEqual(p)
    await expect(unlock(next, PASS)).rejects.toBeInstanceOf(WrongSecretError)
    await expect(
      changePassphrase(keyring, 'wrong wrong wrong', 'another passphrase!'),
    ).rejects.toBeInstanceOf(WrongSecretError)
  })

  it('the recovery key unlocks, in any case and spacing', async () => {
    const { keyring, keys, recoveryKey } = await createVaultKeys(PASS, kdf)
    expect(recoveryKey).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/)
    const p = payload('recover')
    const id = await rowId(keys, p.tbl, p.pk)
    const sealed = await sealRow(keys, id, p)
    const sloppy = recoveryKey.toLowerCase().replace(/-/g, ' ')
    expect(await openRow(await unlockWithRecovery(keyring, sloppy), id, sealed)).toEqual(p)
    await expect(unlockWithRecovery(keyring, 'AAAA-AAAA')).rejects.toBeInstanceOf(WrongSecretError)
  })

  it('keys cannot be exported', async () => {
    const { keys } = await createVaultKeys(PASS, kdf)
    expect(keys.enc.extractable).toBe(false)
    expect(keys.id.extractable).toBe(false)
  })

  it('a short passphrase is refused', async () => {
    await expect(createVaultKeys('short')).rejects.toThrow(/12/)
  })
})

describe('keyring validation and passphrase normalization', () => {
  const b64 = (n: number) => btoa('a'.repeat(n))
  const bad: Array<[string, (k: Keyring) => Keyring]> = [
    ['alg', (k) => ({ ...k, kdf: { ...k.kdf, alg: 'scrypt' } as unknown as KdfParams })],
    ['parallelism', (k) => ({ ...k, kdf: { ...k.kdf, parallelism: 2 } as unknown as KdfParams })],
    ['memory too big', (k) => ({ ...k, kdf: { ...k.kdf, memoryKiB: 4_000_000 } })],
    ['memory just over 256 MiB', (k) => ({ ...k, kdf: { ...k.kdf, memoryKiB: 262_145 } })],
    ['memory non-integer', (k) => ({ ...k, kdf: { ...k.kdf, memoryKiB: '1024' as unknown as number } })],
    ['iterations too big', (k) => ({ ...k, kdf: { ...k.kdf, iterations: 2_000_000_000 } })],
    ['salt length', (k) => ({ ...k, salt: b64(4) })],
    ['salt base64', (k) => ({ ...k, salt: '***not base64***' })],
    ['wrappedDk length', (k) => ({ ...k, wrappedDk: b64(59) })],
    ['wrappedDk base64', (k) => ({ ...k, wrappedDk: '***not base64***' })],
    ['wrappedDkRecovery length', (k) => ({ ...k, wrappedDkRecovery: b64(61) })],
    ['vaultId', (k) => ({ ...k, vaultId: '' })],
  ]

  it.each(bad)('a keyring with a bad %s is refused without running Argon2', async (_name, damage) => {
    const { keyring } = await createVaultKeys(PASS, kdf)
    const broken = damage(keyring)
    const started = performance.now()
    await expect(unlock(broken, PASS)).rejects.toBeInstanceOf(DamagedKeyringError)
    await expect(unlockWithRecovery(broken, 'AAAA')).rejects.toBeInstanceOf(DamagedKeyringError)
    await expect(changePassphrase(broken, PASS, 'another passphrase!')).rejects.toBeInstanceOf(
      DamagedKeyringError,
    )
    expect(performance.now() - started).toBeLessThan(500)
  })

  // A vault created with parameters unlock refuses could never be opened again.
  it.each([
    ['memory just over 256 MiB', { memoryKiB: 262_145 }],
    ['memory too small', { memoryKiB: 4 }],
    ['zero iterations', { iterations: 0 }],
    ['too many iterations', { iterations: 17 }],
    ['parallelism', { parallelism: 2 }],
    ['alg', { alg: 'scrypt' }],
  ])('a vault is not created with KDF parameters unlock would refuse (%s)', async (_name, change) => {
    const bad = { ...kdf, ...change } as unknown as KdfParams
    await expect(createVaultKeys(PASS, bad)).rejects.toThrow(/key derivation/)
  })

  it('unlocks with the same passphrase in a different Unicode form', async () => {
    const text = 'café naïve résumé'
    const { keyring, keys } = await createVaultKeys(text.normalize('NFD'), kdf)
    const p = payload('x')
    const id = await rowId(keys, p.tbl, p.pk)
    const sealed = await sealRow(keys, id, p)
    const again = await unlock(keyring, text.normalize('NFC'))
    expect(await openRow(again, id, sealed)).toEqual(p)
  })

  it('counts the minimum length in code points of the normalized passphrase', async () => {
    const text = 'cafénaïve'
    await expect(createVaultKeys(text.normalize('NFC'), kdf)).rejects.toThrow(/12/)
    await expect(createVaultKeys(text.normalize('NFD'), kdf)).rejects.toThrow(/12/)
  })
})
