// Creating and joining the encrypted vault (spec §6, §9.4, §12). The keyring is the only thing sent here; rows go
// through the engine.
import type { SqlClient } from '../db/SqlClient';
import { SYNCED_COLUMNS_KEY } from './absorb';
import { changePassphrase, createVaultKeys, unlock, type KdfParams, type VaultKeys } from './crypto';
import type { Keyring } from './protocol';
import { DERIVED_PENDING_KEY } from './derived';
import { DERIVED_TODO_KEY } from './engine';
import { SYNCED_TABLES } from './tables';
import type { SyncTransport } from './transport';

export class NoVaultError extends Error {
  constructor() {
    super('This server has no vault yet');
    this.name = 'NoVaultError';
  }
}

const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** Marks every synced row dirty, so the next push sends the whole database. The pk is json_array over the pk
 *  columns, the same text the triggers write (R9). */
export async function markAllDirty(db: SqlClient): Promise<void> {
  for (const t of SYNCED_TABLES) {
    // `WHERE true`: an upsert after INSERT … SELECT needs one to parse.
    await db.execute(
      `INSERT INTO sync_dirty(tbl, pk) SELECT ?, json_array(${t.pk.map(ident).join(', ')}) FROM ${ident(t.name)}
       WHERE true ON CONFLICT DO NOTHING`,
      [t.name],
    );
  }
}

/** A vault made locally and not yet on the server: nothing is sent or saved until commitSyncVault. */
export interface PendingVault {
  keyring: Keyring;
  keys: VaultKeys;
}

export class VaultExistsError extends Error {
  constructor() {
    super('This server already has a vault (409)');
    this.name = 'VaultExistsError';
  }
}

/** Makes the keys and the recovery key locally. Nothing reaches the server or the database, so a person can see the
 *  recovery key first and abandon the step at no cost. */
export async function prepareSyncVault(
  passphrase: string,
  kdf?: KdfParams,
): Promise<{ pending: PendingVault; recoveryKey: string }> {
  const { keyring, recoveryKey, keys } = await createVaultKeys(passphrase, kdf);
  return { pending: { keyring, keys }, recoveryKey };
}

const isConflict = (e: unknown): boolean => e instanceof Error && /\b409\b/.test(e.message);

/** Puts a prepared vault on the server, then marks every row for the first push. What the database agreed with an
 *  earlier vault (sync_rows, the pull cursor, the retry list) is forgotten: the new vault is empty, so nothing in it
 *  is agreed yet. Three records stay, as they describe this database, not any vault: the column snapshot, without which
 *  the next update could not absorb the columns pulled from now on (absorb.ts), the sources still waiting for a
 *  link or relation target (derived.ts), which a device joining the new vault may bring, and the rows whose derived
 *  data a cut pull left to rebuild (engine.ts).
 *  Safe to call again after a failure: when the server already holds this very keyring the put is skipped and the
 *  local steps run again. Throws VaultExistsError, touching nothing, when the server holds another vault. */
export async function commitSyncVault(db: SqlClient, transport: SyncTransport, pending: PendingVault): Promise<VaultKeys> {
  const existing = await transport.getVault();
  if (existing && existing.vaultId !== pending.keyring.vaultId) throw new VaultExistsError();
  if (!existing) {
    try {
      await transport.putVault(pending.keyring);
    } catch (e) {
      if (isConflict(e)) throw new VaultExistsError();
      throw e;
    }
  }
  await db.execute('DELETE FROM sync_rows');
  await db.execute('DELETE FROM sync_meta WHERE key NOT IN (?, ?, ?)', [SYNCED_COLUMNS_KEY, DERIVED_PENDING_KEY, DERIVED_TODO_KEY]);
  await markAllDirty(db);
  return pending.keys;
}

/** Creates the vault on a server that has none: prepare, then commit. Throws when the server has one (409). */
export async function createSyncVault(
  db: SqlClient,
  transport: SyncTransport,
  passphrase: string,
  kdf?: KdfParams,
): Promise<{ keys: VaultKeys; recoveryKey: string }> {
  const { pending, recoveryKey } = await prepareSyncVault(passphrase, kdf);
  const keys = await commitSyncVault(db, transport, pending);
  return { keys, recoveryKey };
}

/** Unlocks the server's vault. Throws WrongSecretError for a wrong passphrase, NoVaultError when there is none. */
export async function joinSyncVault(transport: SyncTransport, passphrase: string): Promise<VaultKeys> {
  const keyring = await transport.getVault();
  if (!keyring) throw new NoVaultError();
  return unlock(keyring, passphrase);
}

/** The keyring on the server changed between this device's read and its rewrap: another device changed the
 *  passphrase first. Nothing was overwritten. */
export class PassphraseChangedElsewhereError extends Error {
  constructor() {
    super('The passphrase was changed on another device');
    this.name = 'PassphraseChangedElsewhereError';
  }
}

/** Wraps the same data key under a new passphrase (spec §6): every device keeps syncing; the old passphrase stops
 *  opening the vault. Throws WrongSecretError for a wrong current passphrase, PassphraseChangedElsewhereError when
 *  another device changed it in between (the server's compare-and-swap, 409). */
export async function changeVaultPassphrase(transport: SyncTransport, current: string, next: string): Promise<void> {
  const keyring = await transport.getVault();
  if (!keyring) throw new NoVaultError();
  const changed = await changePassphrase(keyring, current, next);
  try {
    await transport.rewrap(keyring.wrappedDk, changed);
  } catch (e) {
    if (isConflict(e)) throw new PassphraseChangedElsewhereError();
    throw e;
  }
}
