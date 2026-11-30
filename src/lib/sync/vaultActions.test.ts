// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { WrongSecretError } from './crypto';
import { createMemoryKeyStore } from './keyStore';
import { createMemoryTransport } from './memoryTransport';
import { createVaultActions } from './vaultActions';
import { VaultExistsError } from './vault';

const KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const PASSPHRASE = 'a long vault passphrase';

async function setup() {
  const db = createTestClient();
  await runMigrations(db, { schemaOnly: true });
  const transport = createMemoryTransport();
  const keyStore = createMemoryKeyStore();
  return { db, transport, keyStore, actions: createVaultActions({ db, transport, keyStore, kdf: KDF }) };
}

describe('vault actions', () => {
  it('getVault reports no vault, then the keyring', async () => {
    const { actions } = await setup();
    expect(await actions.getVault()).toBeNull();
    await actions.commit((await actions.prepare(PASSPHRASE)).pending);
    expect((await actions.getVault())?.vaultId).toBeTruthy();
  });

  it('prepare sends nothing and saves nothing (a reload on the recovery step is safe)', async () => {
    const { actions, keyStore, transport } = await setup();
    const { recoveryKey } = await actions.prepare(PASSPHRASE);
    expect(recoveryKey.length).toBeGreaterThan(10);
    expect(await transport.getVault()).toBeNull();
    expect(await keyStore.load()).toBeNull();
  });

  it('commit puts the vault on the server and saves the keys', async () => {
    const { actions, keyStore, transport } = await setup();
    const { pending } = await actions.prepare(PASSPHRASE);
    const vault = await actions.commit(pending);
    expect(vault.vaultId).toBe((await transport.getVault())?.vaultId);
    expect(vault.deviceId).toBeTruthy();
    expect(await keyStore.load()).toEqual(vault);
  });

  it('commit rejects with VaultExistsError and saves nothing when another vault exists', async () => {
    const { actions, keyStore, transport } = await setup();
    const other = await setup();
    const o = await other.actions.prepare(PASSPHRASE);
    await other.actions.commit(o.pending);
    await transport.putVault((await other.transport.getVault())!);
    const { pending } = await actions.prepare(PASSPHRASE);
    await expect(actions.commit(pending)).rejects.toBeInstanceOf(VaultExistsError);
    expect(await keyStore.load()).toBeNull();
  });

  it('commit retried after a failure that followed putVault completes and saves', async () => {
    const { db, transport, keyStore } = await setup();
    let fail = true;
    const flaky = {
      ...keyStore,
      async save(v: Parameters<typeof keyStore.save>[0]) {
        if (fail) { fail = false; throw new Error('disk full'); }
        return keyStore.save(v);
      },
    };
    const actions = createVaultActions({ db, transport, keyStore: flaky, kdf: KDF });
    const { pending } = await actions.prepare(PASSPHRASE);
    await expect(actions.commit(pending)).rejects.toThrow('disk full');
    expect((await transport.getVault())?.vaultId).toBe(pending.keyring.vaultId);
    expect(await keyStore.load()).toBeNull();
    const vault = await actions.commit(pending);
    expect(await keyStore.load()).toEqual(vault);
  });

  it('join saves the vault', async () => {
    const { db, actions, transport } = await setup();
    const created = { vault: await actions.commit((await actions.prepare(PASSPHRASE)).pending) };
    const joiner = createMemoryKeyStore();
    const vault = await createVaultActions({ db, transport, keyStore: joiner, kdf: KDF }).join(PASSPHRASE);
    expect(vault.vaultId).toBe(created.vault.vaultId);
    expect(vault.deviceId).not.toBe(created.vault.deviceId);
    expect(await joiner.load()).toEqual(vault);
  });

  it('a wrong passphrase saves nothing', async () => {
    const { db, actions, transport } = await setup();
    await actions.commit((await actions.prepare(PASSPHRASE)).pending);
    const joiner = createMemoryKeyStore();
    const joining = createVaultActions({ db, transport, keyStore: joiner, kdf: KDF });
    await expect(joining.join('not the right passphrase')).rejects.toBeInstanceOf(WrongSecretError);
    expect(await joiner.load()).toBeNull();
  });
});
