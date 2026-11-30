// Setting up sync on the Mac (plan 3, Task 4): create the vault from this Mac's notes, join it from an empty Mac, or
// reconnect to the vault this database already belongs to. A Mac with notes never joins another vault: the join
// empties the synced tables first (their seeds would meet the pulled rows, as on the web, P2-R20).
import { newId } from '../db/ids';
import type { SqlClient } from '../db/SqlClient';
import { SYNCED_COLUMNS_KEY } from './absorb';
import { BACKUP_KEY, backupDatabase } from './backup';
import { unlock, type KdfParams } from './crypto';
import type { DesktopSyncDeps } from './desktopSync';
import type { StoredVault } from './keyStore';
import { getMeta, setMeta } from './rows';
import { SYNCED_TABLES } from './tables';
import { commitSyncVault, NoVaultError, prepareSyncVault } from './vault';
import type { UnlockActions } from './vaultActions';
import { JOINED_KEY, joinVault, markJoined, VAULT_KEY, type SyncVault } from './webBoot';

/** create: the server has no vault. join: it has one and this Mac holds no notes. reconnect: it holds the vault this
 *  database joined or created. resume: the vault this database started joining, its first pull cut short (reconnect
 *  finishes it). refused: it holds another vault and this Mac has notes. */
export type MacStep = 'create' | 'join' | 'reconnect' | 'resume' | 'refused';

export class MacHasNotesError extends Error {
  name = 'MacHasNotesError';
  constructor() {
    super('This computer already has notes');
  }
}

export interface DesktopSetup extends UnlockActions {
  step(): Promise<MacStep>;
  /** Unlocks the vault this database belongs to again, and finishes a join that was cut. */
  reconnect(passphrase: string): Promise<StoredVault>;
  /** Empties the server of a vault this database never joined ('refused'), so it can create one from its notes. */
  eraseServerVault(): Promise<void>;
}

/** A note is any object but a daily never written in (a fresh Mac opens today's daily), plus attachments and habit
 *  check-ins. Anything here would be lost by a join. */
export async function macHasNotes(db: SqlClient): Promise<boolean> {
  const [{ n }] = await db.select<{ n: number }>(
    `SELECT (SELECT count(*) FROM objects o
              WHERE EXISTS (SELECT 1 FROM object_docs d WHERE d.object_id = o.id)
                 OR NOT EXISTS (SELECT 1 FROM object_types t WHERE t.id = o.type_id AND t.is_builtin = 1 AND t.name = 'Daily Note'))
          + (SELECT count(*) FROM attachments) + (SELECT count(*) FROM habit_checkins) AS n`,
  );
  return n > 0;
}

/** Empties every synced table, children first, then the sync bookkeeping the deletes just filled. The column snapshot
 *  stays: it describes this database (vault.ts). */
async function emptyForJoin(db: SqlClient): Promise<void> {
  for (const t of [...SYNCED_TABLES].reverse()) await db.execute(`DELETE FROM "${t.name}"`);
  await db.execute('DELETE FROM sync_rows');
  await db.execute('DELETE FROM sync_dirty');
  await db.execute('DELETE FROM sync_meta WHERE key <> ?', [SYNCED_COLUMNS_KEY]);
}

export function desktopSetup({ db, transport, keyStore }: DesktopSyncDeps, kdf?: KdfParams): DesktopSetup {
  const vaultOf = (stored: StoredVault): SyncVault => ({ db, transport, keyStore, stored });
  /** Remembers the copy taken before setup, once the setup's own sync_meta clearing is past. */
  const remember = async (backup: string | null) => {
    if (backup) await setMeta(db, BACKUP_KEY, backup);
  };

  /** The server's keyring and the keys the passphrase opens; throws before anything is touched. */
  async function unlockServer(passphrase: string): Promise<StoredVault> {
    const keyring = await transport.getVault();
    if (!keyring) throw new NoVaultError();
    return { vaultId: keyring.vaultId, deviceId: newId(), keys: await unlock(keyring, passphrase) };
  }

  return {
    getVault: () => transport.getVault(),
    async step() {
      const server = await transport.getVault();
      if (!server) return 'create';
      if ((await getMeta(db, VAULT_KEY)) === server.vaultId) return (await getMeta(db, JOINED_KEY)) === '1' ? 'reconnect' : 'resume';
      return (await macHasNotes(db)) ? 'refused' : 'join';
    },
    prepare: (passphrase) => prepareSyncVault(passphrase, kdf),
    // The vault id is marked before the keys are saved: a Mac stopped in between reconnects with the passphrase.
    async commit(pending) {
      const backup = await backupDatabase(db);
      const keys = await commitSyncVault(db, transport, pending);
      await remember(backup);
      await markJoined(db, pending.keyring.vaultId);
      const stored: StoredVault = { vaultId: pending.keyring.vaultId, deviceId: newId(), keys };
      await keyStore.save(stored);
      return stored;
    },
    async join(passphrase) {
      const stored = await unlockServer(passphrase);
      if (await macHasNotes(db)) throw new MacHasNotesError();
      const backup = await backupDatabase(db);
      await emptyForJoin(db);
      await remember(backup);
      // From here this database belongs to the vault: a cut first pull is finished by reconnect.
      await setMeta(db, VAULT_KEY, stored.vaultId);
      await keyStore.save(stored);
      await joinVault(vaultOf(stored), undefined, true);
      return stored;
    },
    // ponytail: erases the vault the server holds now, not the one the confirmation showed; a vault created in the
    // seconds between is erased too. Never the vault this database belongs to.
    async eraseServerVault() {
      const server = await transport.getVault();
      if (!server) return;
      if ((await getMeta(db, VAULT_KEY)) === server.vaultId) throw new Error('This computer belongs to the vault on the server');
      await transport.eraseVault(server.vaultId);
    },
    async reconnect(passphrase) {
      const stored = await unlockServer(passphrase);
      if ((await getMeta(db, VAULT_KEY)) !== stored.vaultId) throw new Error('This computer belongs to another vault');
      await keyStore.save(stored);
      if ((await getMeta(db, JOINED_KEY)) !== '1') await joinVault(vaultOf(stored), undefined, true);
      return stored;
    },
  };
}
