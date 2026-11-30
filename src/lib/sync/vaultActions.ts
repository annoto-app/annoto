// The unlock screen's actions (controller ruling P2-R17): the screen is pure UI, this wires it to the vault, the
// server and the key store. Keys are saved only after the vault call succeeded.
import { newId } from '../db/ids';
import type { SqlClient } from '../db/SqlClient';
import { unlock, type KdfParams } from './crypto';
import type { KeyStore, StoredVault } from './keyStore';
import type { Keyring } from './protocol';
import type { SyncTransport } from './transport';
import { commitSyncVault, NoVaultError, prepareSyncVault, type PendingVault } from './vault';

export interface UnlockActions {
  /** null = no vault on the server (204). */
  getVault(): Promise<Keyring | null>;
  /** Throws WrongSecretError, DamagedKeyringError or a network error. */
  join(passphrase: string): Promise<StoredVault>;
  /** Makes the keys locally: nothing is sent to the server or saved. */
  prepare(passphrase: string): Promise<{ recoveryKey: string; pending: PendingVault }>;
  /** Puts the vault on the server, resets the local sync state, saves the keys. Throws VaultExistsError when the
   *  server has another vault; safe to call again after any other failure. */
  commit(pending: PendingVault): Promise<StoredVault>;
}

export interface VaultActionDeps {
  db: SqlClient;
  transport: SyncTransport;
  keyStore: KeyStore;
  kdf?: KdfParams;
}

export function createVaultActions({ db, transport, keyStore, kdf }: VaultActionDeps): UnlockActions {
  return {
    getVault: () => transport.getVault(),
    async join(passphrase) {
      // One fetch: the vault id and the keys must come from the same keyring.
      const keyring = await transport.getVault();
      if (!keyring) throw new NoVaultError();
      const keys = await unlock(keyring, passphrase);
      const vault: StoredVault = { vaultId: keyring.vaultId, deviceId: newId(), keys };
      await keyStore.save(vault);
      return vault;
    },
    prepare: (passphrase) => prepareSyncVault(passphrase, kdf),
    async commit(pending) {
      const keys = await commitSyncVault(db, transport, pending);
      const vault: StoredVault = { vaultId: pending.keyring.vaultId, deviceId: newId(), keys };
      await keyStore.save(vault);
      return vault;
    },
  };
}
