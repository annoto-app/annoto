// The sync engine (spec §11): push local changes, pull and apply others'. No BEGIN/COMMIT anywhere; every
// step is idempotent, so a cycle cut halfway is simply redone. Row SQL lives in rows.ts, applying pulled changes in
// apply.ts, stale-push merges in resolve.ts.
import type { SqlClient } from '../db/SqlClient';
import { createApplier, type AppliedChange } from './apply';
import { DELETED_HASH, rowHash, type Row } from './canonical';
import { rowId, sealRow, toB64, type RowPayload, type VaultKeys } from './crypto';
import { SchemaMismatchError, isHeld, openPage, type Held, type Incoming } from './incoming';
import { MAX_BODY_BYTES, MAX_PUSH_CHANGES, type PulledChange, type PushChange, type PushResult } from './protocol';
import { createResolver } from './resolve';
import * as rows from './rows';
import { SYNC_EPOCH } from './schemaVersion';
import { SYNCED_TABLES, encodePk, type SyncedTable } from './tables';
import type { SyncTransport } from './transport';

export { SchemaMismatchError };
export type { AppliedChange };

export const MAX_PUSH_BYTES = 8 * 1024 * 1024;
export const MAX_STALE_RETRIES = 3;
const PULL_LIMIT = 500;
/** sync_meta: rowIds a constraint kept out of a pull (R17), cascaded tombstones held for their parent (R18), and
 *  entries from an older epoch or for a table this device does not know (spec §8), fetched again by every pull
 *  until they apply. */
const UNAPPLIED = 'unapplied';
/** sync_meta: which entries on the retry list are held until an update (§8), and by which build: { sig, held }. A pull
 *  of the same build takes them as they are, without fetching each again (M5). */
const HELD_KEY = 'held_entries';
/** What decides whether a held entry can apply: the epoch and the tables this build knows. */
const BUILD_SIGNATURE = `${SYNC_EPOCH}:${SYNCED_TABLES.map((t) => t.name).join(',')}`;
/** sync_meta: the rows of the batch a pull is applying, kept until onApplied has seen them (I2). A pull cut between
 *  the two (a closed tab) leaves them here, and the next pull hands them to onApplied before anything else: the redo
 *  would skip the rows already applied, and a page past the cursor is never fetched again, so neither would ever
 *  reach onApplied. It describes this database, not a vault, so creating a vault keeps it (vault.ts). */
export const DERIVED_TODO_KEY = 'derived_todo';

/** pushed: rows the server took. merged: stale rows that ended merged and in sync. conflicts: sync_conflicts rows
 *  written. rejected: rowIds still not in sync (stale after MAX_STALE_RETRIES, unmergeable, or too big). */
export interface PushReport { pushed: number; merged: number; conflicts: number; rejected: string[] }
/** unapplied: rowIds whose apply hit a constraint (spec §9.4 tags). outdated: device ids that sent entries from a
 *  lower epoch, held until they update (spec §8). */
export interface PullReport { applied: number; damaged: string[]; unapplied: string[]; outdated: string[]; lastRev: number }

/** What one push request may carry. */
export interface PushLimits {
  /** Changes per request: the server answers 400 above it. */
  changes: number;
  /** Bytes a batch fills up to; one change bigger than this goes in a request of its own. */
  batchBytes: number;
  /** Bytes the server takes at all (413 above it): a change bigger than this is reported and stays dirty. */
  bodyBytes: number;
}
export const PUSH_LIMITS: PushLimits = { changes: MAX_PUSH_CHANGES, batchBytes: MAX_PUSH_BYTES, bodyBytes: MAX_BODY_BYTES };

export interface EngineDeps {
  db: SqlClient;
  transport: SyncTransport;
  keys: VaultKeys;
  deviceId: string;
  /** false on the web: blob entries arrive without ciphertext and are fetched lazily. */
  blobs: boolean;
  /** Rows this device's data changed by sync: those a pull applied, and those a stale push's merge wrote (merged,
   *  or brought back). The app rebuilds their derived data (derived.ts). */
  onApplied?: (changes: AppliedChange[]) => Promise<void>;
  /** Entries asked for per pull page (default PULL_LIMIT); tests use small pages. */
  pullLimit?: number;
  /** Request caps (default PUSH_LIMITS, what the server takes); tests use small ones, so a push of several requests
   *  needs kilobytes, not megabytes. */
  pushLimits?: Partial<PushLimits>;
  /** The build that holds entries (default BUILD_SIGNATURE); tests pass another to act as an updated build. */
  heldSignature?: string;
}

/** `signal`: aborted to stop (a Lock). It is checked before every request and passed to the transport, so it also cuts
 *  the request in flight; then the run throws the signal's reason. Every step is idempotent and the cursor is saved per page
 *  (spec §11), so stopping between two requests loses nothing: the next run goes on from there (I3). */
export interface RunOptions { signal?: AbortSignal }

export interface SyncEngine {
  push(opts?: RunOptions): Promise<PushReport>;
  pull(opts?: RunOptions): Promise<PullReport>;
  cycle(opts?: RunOptions): Promise<{ push: PushReport; pull: PullReport }>;
}

/** A sealed change in a push batch, with what to record once the server takes it. `cascaded`: a delete that came
 *  with its parent's (R18). */
interface Outgoing { t: SyncedTable; pk: unknown[]; hash: string; base: string | null; cascaded: boolean; change: PushChange }

const byteLength = (s: string): number => new TextEncoder().encode(s).length;
/** Request-body bytes of one change. Base64 needs no JSON escaping, so the ciphertext is measured, not copied. */
const changeBytes = (c: PushChange): number => JSON.stringify({ ...c, ciphertext: '' }).length + c.ciphertext.length;
const tableOrder = (t: SyncedTable): number => SYNCED_TABLES.indexOf(t);
const { baseOf, isLocalChange } = rows;

/** The rows kept under DERIVED_TODO_KEY; anything unreadable counts as none. */
function parseTodo(text: string | null): AppliedChange[] {
  try {
    const list: unknown = JSON.parse(text ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter(
      (c): c is AppliedChange => typeof c === 'object' && c !== null && typeof c.tbl === 'string' && Array.isArray(c.pk),
    );
  } catch {
    return [];
  }
}

/** The rowIds kept in sync_meta; anything unreadable counts as none. */
/** The held entries saved by `sig`'s build, by rowId; empty for another build's (they are fetched again). */
function parseHeld(text: string | null, sig: string): Map<string, Held> {
  try {
    const v = JSON.parse(text ?? 'null') as { sig?: unknown; held?: unknown } | null;
    if (!v || v.sig !== sig || !Array.isArray(v.held)) return new Map();
    const ok = (h: Partial<Held>): h is Held =>
      typeof h?.rowId === 'string' && typeof h.device === 'string' && (h.held === 'outdated' || h.held === 'unknown table');
    return new Map((v.held as Partial<Held>[]).filter(ok).map((h) => [h.rowId, { held: h.held, rowId: h.rowId, device: h.device }]));
  } catch {
    return new Map();
  }
}

function parseIds(text: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function createSyncEngine({
  db,
  transport,
  keys,
  deviceId,
  blobs,
  onApplied,
  pullLimit = PULL_LIMIT,
  pushLimits,
  heldSignature = BUILD_SIGNATURE,
}: EngineDeps): SyncEngine {
  const limits: PushLimits = { ...PUSH_LIMITS, ...pushLimits };
  async function push({ signal }: RunOptions = {}): Promise<PushReport> {
    const report: PushReport = { pushed: 0, merged: 0, conflicts: 0, rejected: [] };
    const overhead = byteLength(JSON.stringify({ device: deviceId, changes: [] }));
    const fks = await rows.foreignKeys(db);
    const edges = fks.filter((e) => e.cascade);
    const columns = await rows.localColumns(db);
    const resolver = createResolver({ db, transport, keys, deviceId, columns, fks });
    const staleIds = new Set<string>();
    const stale: Outgoing[] = [];
    const unsettled: rows.RowKey[] = []; // rows this push leaves out of sync
    let batch: Outgoing[] = [];
    let size = overhead;

    function reject(k: rows.RowKey, id: string): void {
      report.rejected.push(id);
      unsettled.push(k);
    }

    async function settle(o: Outgoing | undefined, r: PushResult): Promise<void> {
      if (!o) return;
      if (r.status !== 'ok') {
        staleIds.add(r.rowId);
        return void stale.push(o);
      }
      await rows.setSyncState(db, o.t, o.pk, { rev: r.rev, hash: o.hash, base: o.base });
      // A delete of its own settles: the cascaded deletes it made let go of the rows they kept (R18).
      if (o.hash === DELETED_HASH && !o.cascaded) await rows.releaseRetained(db, edges, o.t, rows.keyRow(o.t, o.pk));
      await rows.clearIfUnchanged(db, o.t, o.pk, o.hash);
      report.pushed += 1;
    }

    /** The cascade parent a delete came with: one that is gone here too (R18). */
    async function goneParent(t: SyncedTable, pk: unknown[], state: rows.SyncState | null) {
      const was: Row = { ...(JSON.parse(state?.base ?? '{}') as Row), ...rows.keyRow(t, pk) };
      for (const p of rows.parentKeys(edges, t, was)) if (!(await rows.readRow(db, p.t, p.pk))) return p;
      return undefined;
    }

    /** R19: a delete waits while one of its cascaded children's is out of sync, so a child edited elsewhere is
     *  never cascaded away by a parent's delete landing alone. */
    const waitsForChild = (t: SyncedTable, pk: unknown[]): boolean =>
      unsettled.some((u) => edges.some((e) => e.parent === t && e.child === u.t && rows.isChildOf(e, u.pk, rows.keyRow(t, pk))));

    async function send(): Promise<void> {
      if (!batch.length) return;
      signal?.throwIfAborted();
      const sent = new Map(batch.map((o) => [o.change.rowId, o]));
      const { results } = await transport.push(deviceId, batch.map((o) => o.change), signal);
      batch = [];
      size = overhead;
      for (const r of results) await settle(sent.get(r.rowId), r);
    }

    async function stage(t: SyncedTable, pk: unknown[], row: Row | null): Promise<void> {
      const hash = await rowHash(row);
      const state = await rows.getSyncState(db, t, pk);
      // Nothing to send (e.g. a row we just pulled). A server-ahead row always goes, with its old base: it is stale.
      if (!isLocalChange(state, hash)) return rows.clearIfUnchanged(db, t, pk, hash);
      const canonicalPk = encodePk(pk);
      const id = await rowId(keys, t.name, canonicalPk);
      // R18: a cascaded delete names its parent, and keeps the row it removes until the parent's delete settles.
      const parent = row ? undefined : await goneParent(t, pk, state);
      const cascadeOf = parent && { tbl: parent.t.name, pk: encodePk(parent.pk) };
      const op = row ? 'upsert' : 'delete';
      // The row goes with the newer columns it carries, so an older device never drops them (spec §8).
      const sent = row && { ...rows.carriedKeys(state, columns.get(t) ?? []), ...row };
      const payload: RowPayload = { tbl: t.name, pk: canonicalPk, op, row: sent, epoch: SYNC_EPOCH, ...(cascadeOf && { cascadeOf }) };
      const ciphertext = toB64(await sealRow(keys, id, payload));
      // A blob table's delete is small and travels as a plain entry, so a device pulling without blob bodies (the
      // web) still learns of it (M4).
      const change: PushChange = { rowId: id, baseRev: state?.rev ?? 0, ciphertext, blob: t.kind === 'blob' && row !== null };
      const bytes = changeBytes(change);
      // Too big for any request the server takes: reported, and left dirty without one.
      if (overhead + bytes > limits.bodyBytes) return reject({ t, pk }, id);
      if (batch.length >= limits.changes || size + 1 + bytes > limits.batchBytes) await send();
      size += (batch.length ? 1 : 0) + bytes;
      const base = sent ? baseOf(t, sent) : parent ? (state?.base ?? null) : null;
      batch.push({ t, pk, hash, base, cascaded: !!parent, change });
      if (size > limits.batchBytes) await send(); // over the batch cap on its own: it goes alone
    }

    /** Merges the stale rows and sends them again, for at most MAX_STALE_RETRIES rounds (spec §11.2). What a merge
     *  wrote here goes to onApplied at once, before the network can cut the push short, as a pull's rows do. */
    async function retryStale(): Promise<void> {
      for (let i = 0; i < MAX_STALE_RETRIES && stale.length; i++) {
        signal?.throwIfAborted(); // a round fetches the server's version of each stale row
        const round = resolver.round();
        // The rows a merge may write are kept under DERIVED_TODO_KEY until onApplied saw them, as a pull's batch is:
        // a push cut in between leaves them for the next pull to hand on (I2).
        const todo = stale.map((o): AppliedChange => ({ tbl: o.t.name, pk: o.pk }));
        if (onApplied) await rows.setMeta(db, DERIVED_TODO_KEY, JSON.stringify(todo));
        for (const o of stale.splice(0)) if ((await round.resolve(o)) === 'failed') reject(o, o.change.rowId);
        report.conflicts += round.conflicts;
        if (onApplied) {
          const keyed = (c: AppliedChange) => `${c.tbl} ${encodePk(c.pk)}`;
          const listed = new Set(todo.map(keyed));
          const all = [...todo, ...round.written.filter((c) => !listed.has(keyed(c)))];
          await rows.setMeta(db, DERIVED_TODO_KEY, JSON.stringify(all)); // with what the round brought back
          if (round.written.length) await onApplied(round.written);
          await rows.setMeta(db, DERIVED_TODO_KEY, '[]');
        }
        for (const k of round.touched) await stage(k.t, k.pk, await rows.readRow(db, k.t, k.pk));
        await send();
      }
      for (const o of stale.splice(0)) reject(o, o.change.rowId);
    }

    // Upserts in dependency order, then deletes children first, a table at a time after the last one's merges: a
    // parent's delete goes only once its children's have settled, so a child edited elsewhere brings the parent
    // back first (spec §9.3). A delete's row is read again then, as a merge may have brought it back.
    const dirty = await rows.listDirty(db);
    const deletes: rows.RowKey[] = [];
    for (const t of SYNCED_TABLES) {
      for (const mark of dirty.filter((d) => d.tbl === t.name)) {
        const pk = JSON.parse(mark.pk) as unknown[]; // R9: bound as values, re-encoded with encodePk
        const row = await rows.readRow(db, t, pk);
        if (row) await stage(t, pk, row);
        else deletes.push({ t, pk });
      }
    }
    await send();
    await retryStale();
    for (const t of [...SYNCED_TABLES].reverse()) {
      for (const { pk } of deletes.filter((d) => d.t === t)) {
        const row = await rows.readRow(db, t, pk);
        if (!row && waitsForChild(t, pk)) unsettled.push({ t, pk }); // left dirty for the next cycle
        else await stage(t, pk, row);
      }
      await send();
      await retryStale();
    }
    report.merged = [...staleIds].filter((id) => !report.rejected.includes(id)).length;
    return report;
  }

  /** Resumable (spec §11.3): each page is applied as it arrives, then the retry list, then the cursor are stored, so
   *  an interrupted pull goes on from its last page. A row a page cannot apply yet waits, as do the rows an earlier
   *  pull left on the retry list, and goes again with a later page that may unblock it, and with every waiting row at
   *  the end of the pull. */
  async function pull({ signal }: RunOptions = {}): Promise<PullReport> {
    const report: PullReport = { applied: 0, damaged: [], unapplied: [], outdated: [], lastRev: 0 };
    const columns = await rows.localColumns(db);
    const fks = await rows.foreignKeys(db);
    const edges = fks.filter((e) => e.cascade);
    let saved = await rows.getMeta(db, UNAPPLIED);
    // What could not apply yet, keyed by rowId so that a newer entry of the row replaces it: rows a constraint kept
    // out (R17, e.g. a child whose parent comes in a later page), cascaded tombstones held for their parent (R18), and
    // entries held until an update (§8), which no retry in this pull can apply.
    const waiting = new Map<string, Incoming | Held>();

    /** The rows a waiting entry waits for: those it references, and the parent its tombstone came with (R18). */
    const awaited = (c: Incoming): string[] =>
      [...(c.row ? rows.parentKeys(fks, c.t, c.row) : []), ...(c.cascadeOf ? [c.cascadeOf] : [])].map((k) => rows.keyOf(k.t, k.pk));

    /** The waiting entries that go again with `batch`: each waiting for a row the batch brings, or for one of these
     *  (they come parents first). With `all`, every one, as other constraints (R14) can be lifted by any write. */
    function retriable(batch: Incoming[], all: boolean): Incoming[] {
      const arriving = new Set(batch.map((c) => rows.keyOf(c.t, c.pk)));
      const out: Incoming[] = [];
      const queue = [...waiting.values()].filter((w): w is Incoming => !isHeld(w));
      for (const w of queue.sort((x, y) => tableOrder(x.t) - tableOrder(y.t))) {
        if (!all && !awaited(w).some((k) => arriving.has(k))) continue;
        out.push(w);
        arriving.add(rows.keyOf(w.t, w.pk));
      }
      return out;
    }

    /** Parents before children for upserts, children before parents for deletes, so a family split across pages
     *  meets in one batch and keeps the delete rules (R12, R18). An upsert that broke a constraint goes again once
     *  after the deletes (R14: a tag deleted and re-created with its name). What still cannot apply waits. */
    async function applyBatch(batch: Incoming[]): Promise<{ applied: AppliedChange[]; failed: string[] }> {
      const counts = { applied: 0, unapplied: [] as string[] };
      const applier = createApplier(db, counts, edges, columns);
      const upserts = batch.filter((c) => c.row).sort((x, y) => tableOrder(x.t) - tableOrder(y.t));
      const deletes = batch.filter((c) => !c.row).sort((x, y) => tableOrder(y.t) - tableOrder(x.t));
      const retry: Incoming[] = [];
      for (const c of upserts) if ((await applier.apply(c)) === 'constraint') retry.push(c);
      await applier.applyDeletes(deletes);
      for (const c of retry) if ((await applier.apply(c)) === 'constraint') counts.unapplied.push(c.rowId);
      const kept = new Set([...counts.unapplied, ...applier.held]);
      for (const c of batch) {
        if (kept.has(c.rowId)) waiting.set(c.rowId, c);
        else waiting.delete(c.rowId);
      }
      report.applied += counts.applied;
      return { applied: applier.applied, failed: counts.unapplied };
    }

    /** Applies entries with the waiting ones they may unblock. An entry from a higher epoch throws
     *  SchemaMismatchError first: nothing from the page applies, and the cursor stays before it (spec §8). */
    async function take(changes: PulledChange[], all = false): Promise<{ applied: AppliedChange[]; failed: string[] }> {
      const opened = await openPage(keys, changes, report.damaged, columns);
      for (const c of changes) waiting.delete(c.rowId);
      const batch: Incoming[] = [];
      for (const c of opened) {
        if (isHeld(c)) hold(c);
        else batch.push(c);
      }
      const applying = [...batch, ...retriable(batch, all)];
      await remember(applying);
      return applyBatch(applying);
    }
    /** Waits on the retry list; the device that sent an entry from a lower epoch is told to update (spec §8). */
    function hold(c: Held): void {
      waiting.set(c.rowId, c);
      if (c.held === 'outdated' && !report.outdated.includes(c.device)) report.outdated.push(c.device);
    }
    /** Stores the retry list and which of it is held, before the cursor moves past what is on it. */
    let savedHeld = await rows.getMeta(db, HELD_KEY);
    async function saveWaiting(): Promise<void> {
      const list = JSON.stringify([...waiting.keys()]);
      if (list !== saved) await rows.setMeta(db, UNAPPLIED, (saved = list));
      const held = JSON.stringify({ sig: heldSignature, held: [...waiting.values()].filter(isHeld) });
      if (held !== savedHeld) await rows.setMeta(db, HELD_KEY, (savedHeld = held));
    }
    async function tell(applied: AppliedChange[]): Promise<void> {
      if (applied.length && onApplied) await onApplied(applied);
    }
    /** Stores the rows a batch is about to apply (DERIVED_TODO_KEY), when anything is told of them. */
    let todo = false;
    async function remember(batch: Incoming[]): Promise<void> {
      if (!onApplied || !batch.length) return;
      await rows.setMeta(db, DERIVED_TODO_KEY, JSON.stringify(batch.map((c): AppliedChange => ({ tbl: c.t.name, pk: c.pk }))));
      todo = true;
    }
    /** Once onApplied has seen the batch. */
    async function forget(): Promise<void> {
      if (!todo) return;
      await rows.setMeta(db, DERIVED_TODO_KEY, '[]');
      todo = false;
    }

    // What an earlier pull applied without telling (cut between a batch and onApplied) goes first, before any request.
    const leftover = onApplied ? parseTodo(await rows.getMeta(db, DERIVED_TODO_KEY)) : [];
    if (leftover.length) {
      todo = true;
      await tell(leftover);
      await forget();
    }

    // The rows an earlier pull left on the retry list wait from the start, so the page that unblocks one takes it
    // along, as if this pull were the one it came in (R17, R18, §8).
    // An entry this build already held cannot apply yet: it waits as it is, unfetched (M5).
    const heldHere = parseHeld(savedHeld, heldSignature);
    const stored: PulledChange[] = [];
    for (const id of parseIds(saved)) {
      const held = heldHere.get(id);
      if (held) {
        hold(held);
        continue;
      }
      signal?.throwIfAborted();
      const entry = await transport.row(id, signal);
      if (entry) stored.push(entry);
    }
    for (const c of await openPage(keys, stored, report.damaged, columns)) {
      if (isHeld(c)) hold(c);
      else waiting.set(c.rowId, c);
    }

    let since = Number((await rows.getMeta(db, rows.LAST_PULLED_REV)) ?? 0);
    for (let more = true; more; ) {
      signal?.throwIfAborted(); // between pages: the last one is applied and its cursor saved
      const page = await transport.pull(since, pullLimit, blobs, signal);
      const { applied } = await take(page.changes);
      await saveWaiting();
      if (page.lastRev !== since) await rows.setMeta(db, rows.LAST_PULLED_REV, String(page.lastRev));
      since = page.lastRev;
      more = page.more;
      await tell(applied);
      await forget();
    }
    const { applied, failed } = await take([], true);
    await saveWaiting();
    // Nothing waits (a constraint, a parent, an update): this database holds all the server had.
    if (waiting.size === 0) await rows.setMeta(db, rows.PULLED_ALL_AT, new Date().toISOString());
    report.unapplied = failed;
    report.lastRev = since;
    await tell(applied);
    await forget();
    return report;
  }

  return {
    push,
    pull,
    async cycle(opts) {
      const pushed = await push(opts);
      return { push: pushed, pull: await pull(opts) };
    },
  };
}
