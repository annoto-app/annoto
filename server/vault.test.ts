// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { NewerVaultError, openVaultStore, parsePush, VAULT_FORMAT, type VaultStore } from './vault.ts';
import { MAX_PULL_BYTES, type Keyring } from '../src/lib/sync/protocol';

let dir: string;
let path: string;
let store: VaultStore;

const change = (rowId: string, baseRev: number, ciphertext = 'AAEC', blob = false) => ({ rowId, baseRev, ciphertext, blob });
const keyring = (wrappedDk: string): Keyring => ({
  vaultId: 'v1', kdf: { alg: 'argon2id', memoryKiB: 64, iterations: 1, parallelism: 1 }, salt: 's', wrappedDk, wrappedDkRecovery: 'r',
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'annoto-vault-'));
  path = join(dir, 'vault.db');
  store = openVaultStore(path);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('vault store, on disk', () => {
  const zeds = (bytes: number) => Buffer.alloc(bytes, 'Z').toString('base64');
  const RUN_OF_Z = Buffer.alloc(3072, 'Z'); // an overflow page holds 4092 bytes after its 4-byte link

  it("a replaced entry's ciphertext leaves the file", () => {
    store.push('d', [change('audio', 0, zeds(200_000), true)]);
    store.push('d', [change('audio', 1)]); // the tombstone of a deleted recording
    const other = new DatabaseSync(path);
    other.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    other.close();
    expect(readFileSync(path).includes(RUN_OF_Z)).toBe(false);
  });

  it('the write-ahead log shrinks back after a large push', () => {
    store.push('d', [change('audio', 0, zeds(6_000_000), true)]);
    store.push('d', [change('note', 0)]);
    expect(statSync(`${path}-wal`).size).toBeLessThan(1024 * 1024);
  });
});

describe('vault format', () => {
  const userVersion = (p: string): number => {
    const db = new DatabaseSync(p);
    const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    db.close();
    return user_version;
  };

  it("a new vault carries this version's format", () => {
    expect(userVersion(path)).toBe(VAULT_FORMAT);
  });

  it('a vault an older server kept, with no format, opens with its rows and gets the format', () => {
    store.push('d', [change('a', 0)]);
    const other = new DatabaseSync(path);
    other.exec('PRAGMA user_version = 0'); // as Annoto 0.2.2 and older left it
    other.close();
    const reopened = openVaultStore(path);
    expect(reopened.row('a')?.ciphertext).toBe('AAEC');
    expect(userVersion(path)).toBe(VAULT_FORMAT);
  });

  it('a vault a newer server kept is refused and left exactly as it was', () => {
    const newer = join(dir, 'newer.db');
    const db = new DatabaseSync(newer);
    db.exec(`PRAGMA user_version = ${VAULT_FORMAT + 1}; CREATE TABLE entries_v2(id INTEGER PRIMARY KEY)`);
    db.close();
    const before = readFileSync(newer);
    expect(() => openVaultStore(newer)).toThrow(NewerVaultError);
    expect(() => openVaultStore(newer)).toThrow(`${newer} was saved by a newer Annoto server (vault format ${VAULT_FORMAT + 1}`);
    expect(readFileSync(newer).equals(before)).toBe(true);
  });
});

describe('vault store', () => {
  it('accepts a new row at base 0 and refuses a stale base', () => {
    expect(store.push('d', [change('r1', 0)]).results).toEqual([{ rowId: 'r1', status: 'ok', rev: 1 }]);
    expect(store.push('d', [change('r1', 0)]).results).toEqual([{ rowId: 'r1', status: 'stale', rev: 1 }]);
    const last = store.push('d', [change('r1', 1)]);
    expect(last.results).toEqual([{ rowId: 'r1', status: 'ok', rev: 2 }]);
    expect(last.lastRev).toBe(2);
  });

  it('keeps only the latest entry per row', () => {
    store.push('d', [change('r1', 0)]);
    store.push('d', [change('r1', 1)]);
    store.push('d', [change('r1', 2)]);
    const db = new DatabaseSync(path);
    expect(db.prepare("SELECT count(*) AS n FROM entries WHERE row_id='r1'").get()).toEqual({ n: 1 });
    db.close();
  });

  it('pull returns the newest per row after the cursor, in pages', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e']) store.push('dev', [change(id, 0)]);
    const first = store.pull(0, 2, true);
    expect(first.changes.map((c) => c.rowId)).toEqual(['a', 'b']);
    expect(first.more).toBe(true);
    const second = store.pull(first.lastRev, 2, true);
    expect(second.changes.map((c) => c.rowId)).toEqual(['c', 'd']);
    const third = store.pull(second.lastRev, 2, true);
    expect(third.changes.map((c) => c.rowId)).toEqual(['e']);
    expect(third.more).toBe(false);
    expect(third.lastRev).toBe(5);
    expect(third.changes[0]).toEqual({ rev: 5, rowId: 'e', ciphertext: 'AAEC', blob: false, device: 'dev' });
  });

  it('pull without blobs leaves blob ciphertext out', () => {
    store.push('d', [change('n', 0), change('b', 0, 'QUJD', true)]);
    const page = store.pull(0, 10, false);
    expect(page.changes.find((c) => c.rowId === 'b')).toMatchObject({ ciphertext: null, blob: true });
    expect(page.changes.find((c) => c.rowId === 'n')?.ciphertext).toBe('AAEC');
    expect(store.pull(0, 10, true).changes.find((c) => c.rowId === 'b')?.ciphertext).toBe('QUJD');
  });

  it('serves a single row and the current revision', () => {
    expect(store.row('x')).toBeNull();
    expect(store.rev()).toBe(0);
    store.push('d', [change('x', 0)]);
    expect(store.row('x')).toEqual({ rev: 1, rowId: 'x', ciphertext: 'AAEC', blob: false, device: 'd' });
    expect(store.rev()).toBe(1);
  });

  it('the keyring is created once and rewrapped only from the current value', () => {
    expect(store.keyring()).toBeNull();
    expect(store.createKeyring(keyring('w1'))).toBe(true);
    expect(store.createKeyring(keyring('other'))).toBe(false);
    expect(store.keyring()).toEqual(keyring('w1'));
    expect(store.rewrap('wrong', keyring('w2'))).toBe(false);
    expect(store.rewrap('w1', keyring('w2'))).toBe(true);
    expect(store.keyring()?.wrappedDk).toBe('w2');
  });

  it('validates and stores a multi-MB ciphertext byte-identical', () => {
    const big = Buffer.alloc(12 * 1024 * 1024, 7).toString('base64');
    const parsed = parsePush({ device: 'd', changes: [{ rowId: 'att', baseRev: 0, ciphertext: big, blob: true }] });
    expect(parsed).not.toBeNull();
    expect(store.push('d', parsed!.changes).results[0].status).toBe('ok');
    expect(store.row('att')?.ciphertext === big).toBe(true);
    const bad = (ciphertext: string) => parsePush({ device: 'd', changes: [{ rowId: 'a', baseRev: 0, ciphertext, blob: false }] });
    for (const c of ['not base64!', 'AAE', 'A===', 'AA=A', '====', 'AAEC=']) expect(bad(c)).toBeNull();
    for (const c of ['AAEC', 'AA==', 'AAE=']) expect(bad(c)).not.toBeNull();
  });

  it('erases the vault it is asked to, rows and keyring, and only that one', () => {
    store.createKeyring(keyring('w1'));
    store.push('d', [change('r1', 0), change('r2', 0)]);
    expect(store.erase('another vault')).toBe(false);
    expect(store.rev()).toBe(2);

    expect(store.erase('v1')).toBe(true);
    expect(store.keyring()).toBeNull();
    expect(store.rev()).toBe(0);
    expect(store.pull(0, 10, true).changes).toEqual([]);
    expect(store.erase('v1')).toBe(false);
    // A new vault starts on the emptied server; its rows never reuse a revision an old device saw.
    expect(store.createKeyring(keyring('w2'))).toBe(true);
    expect(store.push('d', [change('r1', 0)]).results).toEqual([{ rowId: 'r1', status: 'ok', rev: 3 }]);
  });

  it('survives a reopen', () => {
    store.push('d', [change('r1', 0)]);
    store.createKeyring(keyring('w1'));
    store = openVaultStore(path);
    expect(store.rev()).toBe(1);
    expect(store.keyring()).not.toBeNull();
  });
});

describe('pull pages are bounded by bytes too (R16)', () => {
  /** `mib` MiB of bytes as base64: 4/3 as many characters go in the page. */
  const ciphertextOf = (mib: number) => Buffer.alloc(mib * 1024 * 1024, 7).toString('base64');

  // Mirrored for the in-memory vault in src/lib/sync/memoryTransport.test.ts.
  it('large entries split pages by bytes, and one over the budget comes alone', () => {
    const twelve = ciphertextOf(12);
    expect(twelve.length * 2).toBe(MAX_PULL_BYTES); // two of them fill a page exactly
    for (const id of ['a', 'b', 'c']) store.push('d', [change(id, 0, twelve, true)]);
    store.push('d', [change('small', 0)]);
    store.push('d', [change('huge', 0, ciphertextOf(30), true)]); // 40 MiB, over the budget by itself
    store.push('d', [change('after', 0)]);

    const pages: string[][] = [];
    for (let since = 0, more = true; more; ) {
      const page = store.pull(since, 500, true);
      pages.push(page.changes.map((c) => c.rowId));
      since = page.lastRev;
      more = page.more;
    }

    expect(pages).toEqual([['a', 'b'], ['c', 'small'], ['huge'], ['after']]);
    expect(store.pull(0, 500, true).changes[1].ciphertext === twelve).toBe(true);
    // Pulled without blobs, their ciphertext stays on the server and costs the page nothing.
    const light = store.pull(0, 500, false);
    expect(light.changes.map((c) => c.rowId)).toEqual(['a', 'b', 'c', 'small', 'huge', 'after']);
    expect(light.more).toBe(false);
    expect(store.pull(0, 3, false)).toMatchObject({ lastRev: 3, more: true });
  }, 60_000);

  it('a pull without blobs never reads blob ciphertext out of the database', () => {
    // Every statement the store prepares reports the rows SQLite hands it.
    const read: Record<string, unknown>[] = [];
    const prepare = DatabaseSync.prototype.prepare;
    vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      const stmt = prepare.call(this, sql);
      const all = stmt.all.bind(stmt) as (...params: SQLInputValue[]) => Record<string, unknown>[];
      stmt.all = ((...params: SQLInputValue[]) => {
        const rows = all(...params);
        read.push(...rows);
        return rows;
      }) as typeof stmt.all;
      return stmt;
    });
    store = openVaultStore(path);
    // Far more blob ciphertext than a page may hold; withheld, none of it counts or is read.
    for (const id of ['b1', 'b2', 'b3']) store.push('d', [change(id, 0, ciphertextOf(12), true)]);
    store.push('d', [change('note', 0, 'QUJD')]);

    const page = store.pull(0, 500, false);

    expect(page.changes.map((c) => [c.rowId, c.ciphertext])).toEqual([['b1', null], ['b2', null], ['b3', null], ['note', 'QUJD']]);
    expect(page.more).toBe(false);
    const blobBytes = read.filter((r) => r.blob === 1 && r.ciphertext != null);
    expect(blobBytes.map((r) => r.rev)).toEqual([]);
    expect(read.some((r) => r.blob === 0 && r.ciphertext instanceof Uint8Array)).toBe(true); // the spy sees reads
  }, 60_000);
});
