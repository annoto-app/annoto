// Stale pushes (spec §9, §11.2). A row the server refused is rebased on the server's current version: merged
// with it (base = sync_rows.base), written here, and recorded as agreed at the server's rev, so the engine pushes
// the merge with that rev as its base. Only the device whose push went stale merges (R5); the other device pulls
// exactly what it pushes. Update beats delete (§9.3): a row brought back brings its parents (through any foreign
// key, R19) and the children its delete cascaded to (R18); a row kept over a tombstone takes its family with it.
import type { SqlClient } from '../db/SqlClient';
import { newId, nowIso } from '../db/ids';
import type { ProseMirrorJSON } from '../../types/domain';
import type { AppliedChange } from './apply';
import { DELETED_HASH, canonicalJson, rowHash, type Row } from './canonical';
import { DamagedRowError, rowId, type VaultKeys } from './crypto';
import { isHeld, openEntry } from './incoming';
import { mergeDoc } from './mergeDoc';
import { mergeRow } from './mergeRow';
import { mergeTrash } from './mergeTrash';
import * as rows from './rows';
import { encodePk, syncedTable, type SyncedTable } from './tables';
import type { SyncTransport } from './transport';
import { createVersionRepo } from '../db/VersionRepo';

/** rebased: merged, written here and agreed with the server's version. changed: edited here meanwhile, so left
 *  for the next round. failed: cannot be merged (a damaged entry, one held as incoming.ts says, or the merge breaks a
 *  constraint here). */
export type Outcome = 'rebased' | 'changed' | 'failed';

export interface ResolverDeps {
  db: SqlClient;
  transport: SyncTransport;
  keys: VaultKeys;
  deviceId: string;
  /** The local schema's columns of every synced table. */
  columns: rows.Columns;
  /** Every foreign key between synced tables; the cascading ones drive children. */
  fks: rows.ForeignKey[];
}

/** One retry round; each row is resolved at most once in it. */
export interface Round {
  resolve(k: rows.RowKey): Promise<Outcome>;
  /** Rows written or rebased in this round, the stale ones included: the engine pushes what differs. */
  touched: rows.RowKey[];
  /** Rows whose local content this round changed (merged, or brought back): their derived data needs a rebuild. */
  written: AppliedChange[];
  /** sync_conflicts rows written. */
  conflicts: number;
}

/** `row` holds the columns this device has; `unknown` the newer ones it carries (spec §8). `device`: the one that
 *  wrote this version ('' for none). */
interface Remote { rev: number; row: Row | null; unknown: Row; cascadeOf: rows.RowKey | null; device: string }
interface Kept { kind: 'doc' | 'field'; payload: string }
interface Merged { row: Row | null; conflicts: Kept[] }

const CONFLICTS = syncedTable('sync_conflicts');

/** The sync_conflicts id of the notice over an object an edit kept after another device deleted it (update wins,
 *  §9.3). One per object: devices that keep it at the same time write the same row. */
export const keptNoticeId = (objectId: string): string => `kept:${objectId}`;
const isConstraint = (e: unknown): boolean => /constraint failed/i.test(String(e));

function parseJson<T>(text: unknown): T | null {
  if (typeof text !== 'string') return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : null;
  } catch {
    return null;
  }
}

/** A doc merge (spec §9.2). An overlap, or a doc that cannot be read or merged, keeps remote and copies local. */
function mergeDocRow(t: SyncedTable, base: Row | null, local: Row, remote: Row): Merged {
  const merged = mergeRow(t, base, local, remote).row; // the newer updated_at; the doc is set below
  if (local.doc === remote.doc) return { row: merged, conflicts: [] };
  const l = parseJson<ProseMirrorJSON>(local.doc);
  const r = parseJson<ProseMirrorJSON>(remote.doc);
  let m: ReturnType<typeof mergeDoc> | null;
  try {
    m = l && r ? mergeDoc(parseJson<ProseMirrorJSON>(base?.doc), l, r) : null;
  } catch {
    m = null;
  }
  if (!l || !r || !m || m.conflict) return { row: remote, conflicts: [{ kind: 'doc', payload: String(local.doc) }] };
  const text = canonicalJson(m.doc);
  const doc = text === canonicalJson(r) ? remote.doc : text === canonicalJson(l) ? local.doc : JSON.stringify(m.doc);
  return { row: { ...merged, doc }, conflicts: [] };
}

/** Merges by table kind (spec §9); against a delete, the live version wins. */
function mergeVersions(t: SyncedTable, base: Row | null, local: Row | null, remote: Row | null): Merged {
  if (!local || !remote) return { row: local ?? remote, conflicts: [] };
  if (t.kind !== 'row') return { row: local, conflicts: [] };
  if (t.name === 'trash') return { row: mergeTrash(local, remote), conflicts: [] };
  if (t.name === 'object_docs') return mergeDocRow(t, base, local, remote);
  const { row, conflicts } = mergeRow(t, base, local, remote);
  return { row, conflicts: conflicts.length ? [{ kind: 'field', payload: JSON.stringify(conflicts) }] : [] };
}

export function createResolver(d: ResolverDeps): { round(): Round } {
  const { db, keys, fks } = d;
  const edges = fks.filter((e) => e.cascade);

  /** The server's current version; a row it never had counts as deleted at rev 0. One from a higher epoch throws
   *  SchemaMismatchError. null when it cannot be merged yet: an older Annoto wrote it, or it names a table this
   *  device does not know (spec §8). */
  async function fetchRemote(k: rows.RowKey): Promise<Remote | null> {
    const entry = await d.transport.row(await rowId(keys, k.t.name, encodePk(k.pk)));
    if (!entry) return { rev: 0, row: null, unknown: {}, cascadeOf: null, device: '' };
    if (entry.ciphertext === null) throw new DamagedRowError();
    const c = await openEntry(keys, entry, entry.ciphertext, d.columns);
    if (isHeld(c)) return null;
    if (c.t !== k.t || encodePk(c.pk) !== encodePk(k.pk)) throw new DamagedRowError();
    return { rev: c.rev, row: c.row, unknown: c.unknown, cascadeOf: c.cascadeOf, device: entry.device };
  }

  /** The agreed base with the columns it lacks at their default: added since, they held it then (spec §8). */
  let defaults: Promise<Map<string, Row>> | null = null;
  async function withDefaults(t: SyncedTable, base: Row | null): Promise<Row | null> {
    if (!base) return null;
    defaults ??= rows.columnDefaults(db);
    return { ...(await defaults).get(t.name), ...base };
  }

  /** Every row `row` references, cascading or not (R19). */
  const parentKeys = (t: SyncedTable, row: Row): rows.RowKey[] => rows.parentKeys(fks, t, row);

  /** What a row was, as far as this device knows: its key, and its last agreed version if any. */
  const wasRow = (k: rows.RowKey, state: rows.SyncState | null): Row => ({
    ...(parseJson<Row>(state?.base) ?? {}),
    ...rows.keyRow(k.t, k.pk),
  });

  function round(): Round {
    const outcomes = new Map<string, Outcome>();
    const r: Round = { resolve, touched: [], written: [], conflicts: 0 };

    /** Writes `row` over `local` (null: absent) unless the row changed since it was read; false when it did. A
     *  column `row` lacks (another app version's, spec §8) keeps its value here, or takes its default. */
    async function write(k: rows.RowKey, local: Row | null, row: Row): Promise<boolean> {
      const cols = d.columns.get(k.t) ?? [];
      const wanted = rows.pickColumns(row, cols);
      if (local && rows.holds(local, wanted)) return true;
      await rows.writeIf(db, k.t, cols, k.pk, local, wanted);
      const landed = rows.holds(await rows.readRow(db, k.t, k.pk), wanted);
      if (landed) r.written.push({ tbl: k.t.name, pk: k.pk });
      return landed;
    }

    async function keep(k: rows.RowKey, c: Kept): Promise<string> {
      const id = newId();
      const row = { id, tbl: k.t.name, pk: encodePk(k.pk), kind: c.kind, payload: c.payload, device: d.deviceId };
      await rows.addConflict(db, row, nowIso());
      return id;
    }

    /** An object kept by an edit after a delete leaves a notice over it on every device, so the one who deleted it
     *  sees why it is back: kept here over another device's tombstone (a server that never had the row is rev 0), or
     *  deleted here while another device edited it (absent here, though last agreed live). `deletedOn` names the device
     *  that deleted it. */
    async function noteIfKept(k: rows.RowKey, local: Row | null, remote: Remote, state: rows.SyncState | null): Promise<void> {
      const deletedOn = local && !remote.row && remote.rev > 0 ? remote.device
        : !local && remote.row && state && state.hash !== DELETED_HASH ? d.deviceId
        : null;
      if (deletedOn === null) return;
      const id = keptNoticeId(String(k.pk[0]));
      const payload = JSON.stringify({ deletedOn });
      await rows.addConflict(db, { id, tbl: k.t.name, pk: encodePk(k.pk), kind: 'kept', payload, device: d.deviceId }, nowIso());
      r.touched.push({ t: CONFLICTS, pk: [id] });
      r.written.push({ tbl: CONFLICTS.name, pk: [id] });
    }

    async function resolve(k: rows.RowKey): Promise<Outcome> {
      const key = rows.keyOf(k.t, k.pk);
      const known = outcomes.get(key);
      if (known) return known;
      outcomes.set(key, 'rebased'); // in progress: a family member reaching back finds it handled
      const outcome = await rebase(k);
      outcomes.set(key, outcome);
      if (outcome !== 'failed') r.touched.push({ t: k.t, pk: k.pk });
      return outcome;
    }

    async function rebase(k: rows.RowKey): Promise<Outcome> {
      let remote: Remote | null;
      try {
        remote = await fetchRemote(k);
      } catch (e) {
        if (e instanceof DamagedRowError) return 'failed';
        throw e;
      }
      if (!remote) return 'failed';
      const local = await rows.readRow(db, k.t, k.pk);
      const state = await rows.getSyncState(db, k.t, k.pk);
      // Newer columns merge too, as columns this device left unchanged: here they hold the base's value (spec §8).
      const mine = local && { ...rows.carriedKeys(state, d.columns.get(k.t) ?? []), ...local };
      const theirs = remote.row && { ...remote.unknown, ...remote.row };
      const merged = mergeVersions(k.t, await withDefaults(k.t, parseJson<Row>(state?.base)), mine, theirs);
      if (!local && merged.row) for (const p of parentKeys(k.t, merged.row)) await bringBack(p);
      if (k.t.name === 'object_docs' && local && merged.row && merged.row.doc !== local.doc) {
        await createVersionRepo(db).beforeWrite(String(k.pk[0]), String(merged.row.doc), 'merge'); // the note as it stands here
      }
      // The losing version is kept before the merge overwrites it here; it goes again if the write does not land.
      const ids: string[] = [];
      try {
        for (const c of merged.conflicts) ids.push(await keep(k, c));
        if (merged.row && !(await write(k, local, merged.row))) {
          for (const id of ids) await rows.removeConflict(db, id);
          return 'changed';
        }
      } catch (e) {
        if (!isConstraint(e)) throw e;
        for (const id of ids) await rows.removeConflict(db, id);
        return 'failed';
      }
      r.touched.push(...ids.map((id) => ({ t: CONFLICTS, pk: [id] })));
      r.conflicts += ids.length;
      // The family goes first: cut off halfway, this row is not rebased yet, so its next push goes stale again
      // and the family is retried, rather than the row landing alone and a pulled tombstone cascading it away.
      if (local && !remote.row) await keepFamily(k.t, local, remote.cascadeOf);
      if (k.t.name === 'objects') await noteIfKept(k, local, remote, state);
      await rows.markDirty(db, k.t, k.pk); // a family member rebased without a write still has to be pushed
      // The base is the server's version, with the newer columns the merge kept (one it lacks stays as it was).
      const carried = rows.unknownKeys(merged.row ?? {}, d.columns.get(k.t) ?? []);
      const base = rows.baseOf(k.t, theirs && { ...carried, ...theirs });
      await rows.setSyncState(db, k.t, k.pk, { rev: remote.rev, hash: await rowHash(remote.row), base });
      if (!local && remote.row) await restoreChildren(k.t, remote.row);
      if (!local && !remote.row) await rows.releaseRetained(db, edges, k.t, wasRow(k, state)); // deleted on both sides
      return 'rebased';
    }

    /** A parent of a row being brought back: restored from the row our cascaded delete kept, else fetched. */
    async function bringBack(p: rows.RowKey): Promise<void> {
      if (await rows.readRow(db, p.t, p.pk)) return;
      const state = await rows.getSyncState(db, p.t, p.pk);
      const kept = state?.hash === DELETED_HASH ? parseJson<Row>(state.base) : null;
      if (kept) await restoreKept(p, kept);
      else await resolve(p);
    }

    /** Undoes a cascaded delete of ours that landed: the row it kept comes back, to be pushed over its tombstone. */
    async function restoreKept(k: rows.RowKey, row: Row): Promise<void> {
      const key = rows.keyOf(k.t, k.pk);
      if (outcomes.has(key)) return;
      outcomes.set(key, 'rebased');
      for (const p of parentKeys(k.t, row)) await bringBack(p);
      try {
        if (!(await write(k, null, row))) return;
      } catch (e) {
        if (!isConstraint(e)) throw e;
        return;
      }
      r.touched.push({ t: k.t, pk: k.pk });
      await restoreChildren(k.t, row);
    }

    /** A row brought back takes back the children its delete cascaded to: those whose delete landed are restored
     *  from the row they kept (R18), and the dirty ones not sent yet are fetched from the server. */
    async function restoreChildren(t: SyncedTable, row: Row): Promise<void> {
      const dirty = await rows.listDirty(db);
      for (const e of edges.filter((x) => x.parent === t)) {
        for (const kid of await rows.retainedChildren(db, e, row)) await restoreKept({ t: e.child, pk: kid.pk }, kid.row);
        for (const m of dirty.filter((x) => x.tbl === e.child.name)) {
          const pk = JSON.parse(m.pk) as unknown[];
          if (rows.isChildOf(e, pk, row) && !(await rows.readRow(db, e.child, pk))) await resolve({ t: e.child, pk });
        }
      }
    }

    /** A row kept over a tombstone keeps its family: the parents and cascaded children that exist here are rebased
     *  too, so a tombstone over any of them is pushed over in the same round. */
    async function keepFamily(t: SyncedTable, local: Row, cascadeOf: rows.RowKey | null): Promise<void> {
      for (const p of parentKeys(t, local)) if (await rows.readRow(db, p.t, p.pk)) await resolve(p);
      for (const c of await rows.cascadedRows(db, edges, t, local)) await resolve(c);
      // The tombstone came with its parent's delete, which may still be on its way (R18): the parent goes again even
      // unchanged, so that delete goes stale and the deleter brings the family back instead of cascading this away.
      if (cascadeOf && (await rows.readRow(db, cascadeOf.t, cascadeOf.pk)) && (await resolve(cascadeOf)) === 'rebased') {
        const state = await rows.getSyncState(db, cascadeOf.t, cascadeOf.pk);
        if (state) await rows.markAhead(db, cascadeOf.t, cascadeOf.pk, state.rev);
      }
    }

    return r;
  }

  return { round };
}
