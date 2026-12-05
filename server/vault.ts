// The sync vault: opaque, end-to-end encrypted rows. It never decrypts anything and never logs request content.
// One latest entry per row id, compare-and-swap on the row's revision, one keyring JSON.
import { DatabaseSync, constants } from 'node:sqlite';
import { MAX_PULL_BYTES, type Keyring, type PullPage, type PulledChange, type PushChange, type PushResult } from '../src/lib/sync/protocol';

export interface VaultStore {
  keyring(): Keyring | null;
  createKeyring(k: Keyring): boolean; // false when one exists
  rewrap(expectedWrappedDk: string, next: Keyring): boolean; // false when expected ≠ stored
  /** Empties the server: every row and the keyring. False when the vault held is not `vaultId` (or there is none). */
  erase(vaultId: string): boolean;
  push(device: string, changes: PushChange[]): { results: PushResult[]; lastRev: number };
  pull(since: number, limit: number, blobs: boolean): PullPage;
  row(rowId: string): PulledChange | null;
  rev(): number;
}

const MAX_ID = 256;
const MAX_CHANGES = 5000;
// Linear check: a grouped `(...)*` pattern recurses per group and overflows the stack on multi-MB strings.
const BASE64_CHARS = /^[A-Za-z0-9+/]*={0,2}$/;
const isBase64 = (s: string): boolean => s.length > 0 && s.length % 4 === 0 && BASE64_CHARS.test(s);

/** `ciphertext` is null when a pull without blobs withheld it. */
interface EntryRow { rev: number; row_id: string; ciphertext: Uint8Array | null; device: string; blob: number }
/** Base64 characters for `n` bytes. */
const base64Length = (n: number): number => 4 * Math.ceil(n / 3);

/** The vault's data format, kept in SQLite's own `user_version` (as the app's database keeps DATA_FORMAT). Raise it
 *  when a server stores the vault in a way an older one would damage or misread. 0: a vault no server stamped
 *  (Annoto 0.2.2 and older, which never read it). */
export const VAULT_FORMAT = 1;

/** A newer server kept this vault: this one must not open it. */
export class NewerVaultError extends Error {
  readonly format: number;
  constructor(path: string, format: number) {
    super(`${path} was saved by a newer Annoto server (vault format ${format}; this version knows up to ${VAULT_FORMAT}). ` +
      'Not starting, so the vault stays as it is. Run the newer server image again: ' +
      'https://github.com/annoto-app/annoto/blob/main/docs/self-hosting/upgrading.md#going-back');
    this.name = 'NewerVaultError';
    this.format = format;
  }
}

/** Refuses a vault a newer server kept, then stamps this version's format. First thing on open, before any write,
 *  so a refused vault is left as it was. The stamp only goes up. */
function stampVaultFormat(db: DatabaseSync, path: string): void {
  const { user_version: format } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (format > VAULT_FORMAT) {
    db.close();
    throw new NewerVaultError(path, format);
  }
  if (format < VAULT_FORMAT) db.exec(`PRAGMA user_version = ${VAULT_FORMAT}`);
}

export function openVaultStore(path: string): VaultStore {
  const db = new DatabaseSync(path);
  stampVaultFormat(db, path);
  db.exec('PRAGMA journal_mode = WAL');
  // A replaced entry's ciphertext (a deleted recording's audio) is zeroed, and the log shrinks back after a large push
  // instead of keeping its old frames. Both are per connection, set before the authorizer denies pragmas.
  db.exec('PRAGMA secure_delete = ON');
  db.exec('PRAGMA journal_size_limit = 0');
  db.exec(`CREATE TABLE IF NOT EXISTS entries(
    rev INTEGER PRIMARY KEY AUTOINCREMENT, row_id TEXT NOT NULL UNIQUE, ciphertext BLOB NOT NULL,
    device TEXT NOT NULL, blob INTEGER NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS keyring(id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);`);
  db.enableDefensive(true);
  db.setAuthorizer((action) =>
    action === constants.SQLITE_ATTACH || action === constants.SQLITE_DETACH || action === constants.SQLITE_PRAGMA
      ? constants.SQLITE_DENY : constants.SQLITE_OK);

  const q = (sql: string) => db.prepare(sql);
  const selectRow = q('SELECT rev FROM entries WHERE row_id = ?');
  const deleteRow = q('DELETE FROM entries WHERE row_id = ?');
  const insertRow = q('INSERT INTO entries(row_id, ciphertext, device, blob, at) VALUES (?, ?, ?, ?, ?)');
  const maxRev = q('SELECT coalesce(max(rev), 0) AS rev FROM entries');
  // A page is chosen by size first (length() reads no blob content), then read: entries can be 50 MB each. A blob
  // entry's ciphertext is read only when the pull asked for blobs (the first parameter).
  const pageSizes = q('SELECT rev, blob, length(ciphertext) AS bytes FROM entries WHERE rev > ? ORDER BY rev LIMIT ?');
  const pageRows = q(`SELECT rev, row_id, CASE WHEN ? OR blob <> 1 THEN ciphertext END AS ciphertext, device, blob
    FROM entries WHERE rev > ? AND rev <= ? ORDER BY rev`);
  const selectKeyring = q('SELECT json FROM keyring WHERE id = 1');

  const rev = () => (maxRev.get() as { rev: number }).rev;
  const toChange = (r: EntryRow): PulledChange => ({
    rev: r.rev, rowId: r.row_id, blob: r.blob === 1, device: r.device,
    ciphertext: r.ciphertext === null ? null : Buffer.from(r.ciphertext).toString('base64'),
  });
  /** Runs `fn` in one write transaction. */
  function atomically<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  return {
    keyring: () => {
      const r = selectKeyring.get() as { json: string } | undefined;
      return r ? (JSON.parse(r.json) as Keyring) : null;
    },
    createKeyring: (k) => q('INSERT OR IGNORE INTO keyring(id, json) VALUES (1, ?)').run(JSON.stringify(k)).changes === 1,
    rewrap: (expectedWrappedDk, next) => atomically(() => {
      const r = selectKeyring.get() as { json: string } | undefined;
      if (!r || (JSON.parse(r.json) as Keyring).wrappedDk !== expectedWrappedDk) return false;
      q('UPDATE keyring SET json = ? WHERE id = 1').run(JSON.stringify(next));
      return true;
    }),
    // Revisions keep counting up after (AUTOINCREMENT): a device of the old vault never meets one it already saw.
    erase: (vaultId) => atomically(() => {
      const r = selectKeyring.get() as { json: string } | undefined;
      if (!r || (JSON.parse(r.json) as Keyring).vaultId !== vaultId) return false;
      db.exec('DELETE FROM entries; DELETE FROM keyring;');
      return true;
    }),
    push: (device, changes) => atomically(() => {
      const at = new Date().toISOString();
      const results = changes.map((c): PushResult => {
        const current = (selectRow.get(c.rowId) as { rev: number } | undefined)?.rev ?? 0;
        if (current !== c.baseRev) return { rowId: c.rowId, status: 'stale', rev: current };
        deleteRow.run(c.rowId);
        const { lastInsertRowid } = insertRow.run(c.rowId, Buffer.from(c.ciphertext, 'base64'), device, c.blob ? 1 : 0, at);
        return { rowId: c.rowId, status: 'ok', rev: Number(lastInsertRowid) };
      });
      return { results, lastRev: rev() };
    }),
    // R16: at most `limit` entries and MAX_PULL_BYTES of ciphertext, but always one entry, however big.
    pull: (since, limit, blobs) => {
      const sizes = pageSizes.all(since, limit + 1) as { rev: number; blob: number; bytes: number }[];
      let taken = 0;
      let bytes = 0;
      for (const s of sizes.slice(0, limit)) {
        const size = blobs || s.blob !== 1 ? base64Length(s.bytes) : 0;
        if (taken && bytes + size > MAX_PULL_BYTES) break;
        taken += 1;
        bytes += size;
      }
      const lastRev = taken ? sizes[taken - 1].rev : since;
      const page = taken ? (pageRows.all(blobs ? 1 : 0, since, lastRev) as unknown as EntryRow[]) : [];
      return { changes: page.map(toChange), lastRev, more: sizes.length > taken };
    },
    row: (rowId) => {
      const r = q('SELECT rev, row_id, ciphertext, device, blob FROM entries WHERE row_id = ?').get(rowId) as EntryRow | undefined;
      return r ? toChange(r) : null;
    },
    rev,
  };
}

// Boundary validation: each returns null for a malformed body, so the route answers 400.

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parsePush(body: unknown): { device: string; changes: PushChange[] } | null {
  if (!isRecord(body) || !isId(body.device) || !Array.isArray(body.changes) || body.changes.length > MAX_CHANGES) return null;
  const changes: PushChange[] = [];
  for (const c of body.changes) {
    if (!isRecord(c) || !isId(c.rowId) || !Number.isSafeInteger(c.baseRev) || (c.baseRev as number) < 0) return null;
    if (typeof c.ciphertext !== 'string' || !isBase64(c.ciphertext) || typeof c.blob !== 'boolean') return null;
    changes.push({ rowId: c.rowId, baseRev: c.baseRev as number, ciphertext: c.ciphertext, blob: c.blob });
  }
  return { device: body.device, changes };
}

export function parseKeyring(v: unknown): Keyring | null {
  if (!isRecord(v) || !isId(v.vaultId) || !isRecord(v.kdf)) return null;
  const { alg, memoryKiB, iterations, parallelism } = v.kdf;
  if (alg !== 'argon2id' || parallelism !== 1 || !Number.isSafeInteger(memoryKiB) || !Number.isSafeInteger(iterations)) return null;
  if (typeof v.salt !== 'string' || typeof v.wrappedDk !== 'string' || typeof v.wrappedDkRecovery !== 'string') return null;
  return {
    vaultId: v.vaultId, kdf: { alg, memoryKiB: memoryKiB as number, iterations: iterations as number, parallelism },
    salt: v.salt, wrappedDk: v.wrappedDk, wrappedDkRecovery: v.wrappedDkRecovery,
  };
}

export function parseRewrap(v: unknown): { expectedWrappedDk: string; keyring: Keyring } | null {
  if (!isRecord(v) || typeof v.expectedWrappedDk !== 'string') return null;
  const keyring = parseKeyring(v.keyring);
  return keyring ? { expectedWrappedDk: v.expectedWrappedDk, keyring } : null;
}

/** The vault id an erase names. */
export function parseErase(v: unknown): string | null {
  return isRecord(v) && isId(v.vaultId) ? v.vaultId : null;
}

/** A non-negative integer from a query string; `fallback` when absent, null when malformed. */
export function parseCount(raw: string | null, fallback: number): number | null {
  if (raw === null) return fallback;
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}
