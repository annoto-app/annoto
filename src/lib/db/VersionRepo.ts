// Version history (docs/objects.md#version-history): copies of a note's doc kept on this device, so a mistaken edit or a
// bad sync merge can be undone later. The tables stay local: sync never carries them (lib/sync/tables.ts lists what it
// carries), so every device keeps its own history and sync stays small. A copy names its recordings and images but does
// not keep them: a deleted recording still leaves the file (AttachmentRepo), so an old version may show one as missing.
import type { SqlClient } from './SqlClient';
import { fromB64, toB64 } from '../sync/crypto';

/** Why a version was kept: 'edit', the note as it stood before the next change; the others, the note as it stood
 *  right before a sync merge, an import, a restore or an AI client replaced it. */
export type VersionReason = 'edit' | 'merge' | 'import' | 'restore' | 'ai';

export interface DocVersion {
  id: number;
  objectId: string;
  /** When the note was saved like this. */
  savedAt: string;
  reason: VersionReason;
  /** The device that saved it; '' for this one. */
  device: string;
  /** Bytes it takes in the database. */
  size: number;
}

/** A doc that stood still this long is kept before the next change replaces it. */
export const VERSION_IDLE_MS = 5 * 60_000;
/** A note edited without such a pause is kept this often. */
export const VERSION_RUN_MS = 60 * 60_000;
/** The most versions one note keeps; the oldest go first. */
export const VERSIONS_PER_NOTE = 50;
/** All versions together stay under this; the oldest go first, each note's newest last. */
export const VERSIONS_BUDGET_BYTES = 32 * 1024 * 1024;

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
/** Ids per DELETE, under SQLite's limit on bound parameters. */
const DELETE_CHUNK = 500;

export const VERSION_TABLES = [
  `CREATE TABLE IF NOT EXISTS doc_versions (
    id INTEGER PRIMARY KEY,
    object_id TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    kept_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    device TEXT NOT NULL,
    hash TEXT NOT NULL,
    codec TEXT NOT NULL,
    data TEXT NOT NULL,
    size INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_doc_versions_object ON doc_versions(object_id, saved_at)`,
  // The device whose pulled doc is in object_docs: a version of it names that device. `updated_at` tells it from a
  // later save here, which writes its own time.
  `CREATE TABLE IF NOT EXISTS doc_writers (
    object_id TEXT PRIMARY KEY,
    device TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

export interface VersionRepo {
  /** Call before `next` replaces the note's doc; never throws (a failure is logged). Keeps the doc as it stands when it stood still for VERSION_IDLE_MS,
   *  when it kept changing for VERSION_RUN_MS since the last one, or always when `reason` names what replaces it. */
  beforeWrite(objectId: string, next: string | null, reason?: VersionReason): Promise<void>;
  /** Newest first. */
  list(objectId: string): Promise<DocVersion[]>;
  /** The doc's JSON text exactly as it was saved; null when the version is gone. */
  text(id: number): Promise<string | null>;
  /** A pull wrote the note's doc, saved on `device` at `updatedAt`. */
  noteWriter(objectId: string, device: string, updatedAt: string): Promise<void>;
  /** Deletes these notes' versions (the note was deleted for good). */
  removeFor(objectIds: readonly string[]): Promise<void>;
  /** When each kept version was saved, of every note, from `from` (inclusive) to `to` (exclusive), oldest first: how
   *  the Weekly review tells on which days a note was edited. */
  savedBetween(from: string, to: string): Promise<{ objectId: string; at: string }[]>;
}

// gzip through the platform's CompressionStream: a note's JSON shrinks about five times. Where it is missing, the
// text is stored as it is ('json'); a version records how, so both read back.
async function pack(text: string): Promise<{ codec: string; data: string }> {
  if (typeof CompressionStream !== 'function') return { codec: 'json', data: text };
  const body = new Response(new TextEncoder().encode(text)).body;
  if (!body) return { codec: 'json', data: text };
  const zipped = await new Response(body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  return { codec: 'gzip', data: toB64(new Uint8Array(zipped)) };
}

async function unpack(codec: string, data: string): Promise<string> {
  if (codec === 'json') return data;
  if (codec !== 'gzip') throw new Error(`A version stored as "${codec}" can't be read by this Annoto`);
  const body = new Response(fromB64(data) as Uint8Array<ArrayBuffer>).body;
  if (!body) throw new Error('Reading a version failed: no stream');
  return new Response(body.pipeThrough(new DecompressionStream('gzip'))).text();
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const marks = (n: number): string => Array.from({ length: n }, () => '?').join(', ');

async function deleteIds(db: SqlClient, ids: readonly number[]): Promise<void> {
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    const chunk = ids.slice(i, i + DELETE_CHUNK);
    await db.execute(`DELETE FROM doc_versions WHERE id IN (${marks(chunk.length)})`, chunk);
  }
}

/** The versions of one note that thinning drops: every one from the last day stays, then the newest of each hour for a
 *  week, of each day for a month, of each week after; past VERSIONS_PER_NOTE, the oldest. `versions`: newest first. */
export function thinned(versions: readonly { id: number; savedAt: string }[], now: Date): number[] {
  const seen = new Set<string>();
  const kept: number[] = [];
  const doomed: number[] = [];
  for (const v of versions) {
    const t = Date.parse(v.savedAt);
    const age = now.getTime() - t;
    const bucket = age < DAY_MS ? `v${v.id}` : age < WEEK_MS ? `h${Math.floor(t / HOUR_MS)}` : age < 30 * DAY_MS ? `d${Math.floor(t / DAY_MS)}` : `w${Math.floor(t / WEEK_MS)}`;
    if (seen.has(bucket) || kept.length >= VERSIONS_PER_NOTE) doomed.push(v.id);
    else {
      seen.add(bucket);
      kept.push(v.id);
    }
  }
  return doomed;
}

async function thin(db: SqlClient, objectId: string, now: Date): Promise<void> {
  const rows = await db.select<{ id: number; saved_at: string }>(
    'SELECT id, saved_at FROM doc_versions WHERE object_id = ? ORDER BY saved_at DESC, id DESC',
    [objectId],
  );
  await deleteIds(db, thinned(rows.map((r) => ({ id: r.id, savedAt: r.saved_at })), now));
}

/** Drops the oldest versions until all of them fit VERSIONS_BUDGET_BYTES. Each note's newest goes last.
 *  ponytail: reads every version's size once over budget; fine at the budget's few thousand rows. */
async function fitBudget(db: SqlClient, budget = VERSIONS_BUDGET_BYTES): Promise<void> {
  const [{ total }] = await db.select<{ total: number }>('SELECT COALESCE(SUM(size), 0) AS total FROM doc_versions');
  if (total <= budget) return;
  const rows = await db.select<{ id: number; size: number }>(
    `SELECT id, size FROM doc_versions
     WHERE id NOT IN (SELECT MAX(id) FROM doc_versions GROUP BY object_id) ORDER BY saved_at, id`,
  );
  let over = total - budget;
  const doomed: number[] = [];
  for (const r of rows) {
    if (over <= 0) break;
    doomed.push(r.id);
    over -= r.size;
  }
  await deleteIds(db, doomed);
}

export function createVersionRepo(db: SqlClient, clock: () => Date = () => new Date()): VersionRepo {
  /** Copies the stored doc into a version, unless `next` would not change it or the newest version holds it. */
  async function keep(objectId: string, reason: VersionReason, next: string | null): Promise<void> {
    const [cur] = await db.select<{ doc: string; updated_at: string }>(
      'SELECT doc, updated_at FROM object_docs WHERE object_id = ?',
      [objectId],
    );
    if (!cur || cur.doc === next) return;
    const [writer] = await db.select<{ device: string }>(
      'SELECT device FROM doc_writers WHERE object_id = ? AND updated_at = ?',
      [objectId, cur.updated_at],
    );
    const [hash, { codec, data }] = await Promise.all([sha256(cur.doc), pack(cur.doc)]);
    const now = clock();
    // One statement, so two saves racing on one note keep it once.
    await db.execute(
      `INSERT INTO doc_versions (object_id, saved_at, kept_at, reason, device, hash, codec, data, size)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT hash FROM doc_versions WHERE object_id = ? ORDER BY saved_at DESC, id DESC LIMIT 1) IS NOT ?`,
      [objectId, cur.updated_at, now.toISOString(), reason, writer?.device ?? '', hash, codec, data, data.length, objectId, hash],
    );
    await thin(db, objectId, now);
    await fitBudget(db);
  }

  async function keepIfDue(objectId: string, next: string | null, reason?: VersionReason): Promise<void> {
    const [row] = await db.select<{ updated_at: string; last_kept: string | null }>(
      `SELECT updated_at, (SELECT MAX(kept_at) FROM doc_versions WHERE object_id = ?) AS last_kept
       FROM object_docs WHERE object_id = ?`,
      [objectId, objectId],
    );
    if (!row) return;
    const at = clock().getTime();
    const due = reason !== undefined
      || at - Date.parse(row.updated_at) >= VERSION_IDLE_MS
      || (row.last_kept !== null && at - Date.parse(row.last_kept) >= VERSION_RUN_MS);
    if (due) await keep(objectId, reason ?? 'edit', next);
  }

  return {
    async beforeWrite(objectId, next, reason) {
      try {
        await keepIfDue(objectId, next, reason);
      } catch (e) {
        // A version that can't be kept never costs the write it came before.
        console.warn('[annoto] keeping a version of the note failed:', e);
      }
    },
    async list(objectId) {
      const rows = await db.select<{ id: number; object_id: string; saved_at: string; reason: string; device: string; size: number }>(
        'SELECT id, object_id, saved_at, reason, device, size FROM doc_versions WHERE object_id = ? ORDER BY saved_at DESC, id DESC',
        [objectId],
      );
      return rows.map((r) => ({ id: r.id, objectId: r.object_id, savedAt: r.saved_at, reason: r.reason as VersionReason, device: r.device, size: r.size }));
    },
    async text(id) {
      const [row] = await db.select<{ codec: string; data: string }>('SELECT codec, data FROM doc_versions WHERE id = ?', [id]);
      return row ? unpack(row.codec, row.data) : null;
    },
    async noteWriter(objectId, device, updatedAt) {
      await db.execute(
        `INSERT INTO doc_writers (object_id, device, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(object_id) DO UPDATE SET device = excluded.device, updated_at = excluded.updated_at`,
        [objectId, device, updatedAt],
      );
    },
    async savedBetween(from, to) {
      // ponytail: scans doc_versions, which the budget keeps to a few thousand rows; an index on saved_at if it grows.
      const rows = await db.select<{ object_id: string; saved_at: string }>(
        'SELECT object_id, saved_at FROM doc_versions WHERE saved_at >= ? AND saved_at < ? ORDER BY saved_at, id',
        [from, to],
      );
      return rows.map((r) => ({ objectId: r.object_id, at: r.saved_at }));
    },
    async removeFor(objectIds) {
      for (let i = 0; i < objectIds.length; i += DELETE_CHUNK) {
        const chunk = objectIds.slice(i, i + DELETE_CHUNK);
        await db.execute(`DELETE FROM doc_versions WHERE object_id IN (${marks(chunk.length)})`, chunk);
        await db.execute(`DELETE FROM doc_writers WHERE object_id IN (${marks(chunk.length)})`, chunk);
      }
    },
  };
}

/** At start-up: drops the versions of notes deleted for good (gone, and not in the Trash), thins every note and fits
 *  the budget. Before the compaction, so the pages it frees leave the file. */
export async function pruneVersions(db: SqlClient, now = new Date(), budget = VERSIONS_BUDGET_BYTES): Promise<void> {
  const gone = 'object_id NOT IN (SELECT id FROM objects) AND object_id NOT IN (SELECT object_id FROM trash)';
  await db.execute(`DELETE FROM doc_versions WHERE ${gone}`);
  await db.execute(`DELETE FROM doc_writers WHERE ${gone}`);
  const rows = await db.select<{ id: number; object_id: string; saved_at: string }>(
    'SELECT id, object_id, saved_at FROM doc_versions ORDER BY object_id, saved_at DESC, id DESC',
  );
  const byNote = new Map<string, { id: number; savedAt: string }[]>();
  for (const r of rows) {
    const list = byNote.get(r.object_id) ?? [];
    list.push({ id: r.id, savedAt: r.saved_at });
    byNote.set(r.object_id, list);
  }
  await deleteIds(db, [...byNote.values()].flatMap((list) => thinned(list, now)));
  await fitBudget(db, budget);
}
