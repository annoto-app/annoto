// @vitest-environment node
import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { createVaultKeys, openRow, rowId, sealRow } from './crypto';
import { createIndexedDbKeyStore, createMemoryKeyStore, type StoredVault } from './keyStore';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;

describe('key store', () => {
  it('memory implementation round-trips and clears', async () => {
    const { keys } = await createVaultKeys('a long vault passphrase', CHEAP_KDF);
    const vault: StoredVault = { vaultId: 'v1', deviceId: 'd1', keys };
    const store = createMemoryKeyStore();
    expect(await store.load()).toBeNull();
    await store.save(vault);
    expect(await store.load()).toEqual(vault);
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('indexeddb implementation keeps usable, non-extractable keys and clears them', async () => {
    const { keys } = await createVaultKeys('a long vault passphrase', CHEAP_KDF);
    const store = createIndexedDbKeyStore('annoto-sync-test');
    expect(await store.load()).toBeNull();
    await store.save({ vaultId: 'v1', deviceId: 'd1', keys });
    const loaded = await store.load();
    expect(loaded?.vaultId).toBe('v1');
    expect(loaded?.keys.enc.extractable).toBe(false);
    const id = await rowId(loaded!.keys, 'objects', '["o1"]');
    const payload = { tbl: 'objects', pk: '["o1"]', op: 'upsert' as const, row: { id: 'o1' }, epoch: 1 };
    const sealed = await sealRow(loaded!.keys, id, payload);
    expect(await openRow(keys, id, sealed)).toEqual(payload);
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});
