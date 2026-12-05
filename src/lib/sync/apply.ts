// Applying pulled changes (spec §11.3), each write guarded against a local edit made meanwhile, with the rules for
// deletes that cascade (R12, R18). The engine pages and orders the changes; this writes them.
import type { SqlClient } from '../db/SqlClient';
import { rowHash, type Row } from './canonical';
import type { Incoming } from './incoming';
import * as rows from './rows';
import type { SyncedTable } from './tables';
import { createVersionRepo } from '../db/VersionRepo';

export interface AppliedChange { tbl: string; pk: unknown[] }

const { keyOf } = rows;

/** Applies one batch of a pull (a page, with the waiting rows it may unblock). `applied` goes to onApplied; `held`
 *  lists cascaded tombstones waiting for their parent (R18); rows a constraint kept out go to `report.unapplied`
 *  (spec §9.4). `edges` cascade; `columns` are the local schema's. */
export function createApplier(
  db: SqlClient,
  report: { applied: number; unapplied: string[] },
  edges: rows.ForeignKey[],
  columns: rows.Columns,
) {
  const applied: AppliedChange[] = [];
  const held: string[] = [];
  const versions = createVersionRepo(db);

  /** True when the row holds a change the server has not taken (see rows.isLocalChange). */
  async function hasLocalChange(t: SyncedTable, pk: unknown[], row: Row | null): Promise<boolean> {
    return (await rows.isDirty(db, t, pk)) && rows.isLocalChange(await rows.getSyncState(db, t, pk), await rowHash(row));
  }

  /** Clears the dirty marks holding no change (a pull or push left them) on the rows deleting this one would cascade
   *  to, so that only an edit, even one saved after this, keeps the guarded delete from cascading. */
  async function clearCascadeMarks(t: SyncedTable, pk: unknown[]): Promise<void> {
    const local = await rows.readRow(db, t, pk);
    if (!local) return;
    for (const k of await rows.cascadedRows(db, edges, t, local)) {
      if (!(await rows.isDirty(db, k.t, k.pk))) continue;
      const hash = await rowHash(k.row);
      if (!rows.isLocalChange(await rows.getSyncState(db, k.t, k.pk), hash)) await rows.clearIfUnchanged(db, k.t, k.pk, hash);
    }
  }

  /** Applies one change; 'constraint' when the write broke one (e.g. a tag name taken locally). */
  async function apply(c: Incoming): Promise<'constraint' | undefined> {
    const { t, pk, row } = c;
    const state = await rows.getSyncState(db, t, pk);
    if (state && state.rev >= c.rev) return; // already here: our own push, or pulled before
    // An entry lacking columns this device has (no device that wrote it knew them) leaves them as they are. They are
    // read first, before the dirty check, so an edit to them from here on shows in the read-back.
    const cols = columns.get(t) ?? [];
    const lacked = row ? cols.filter((col) => !Object.hasOwn(row, col)) : [];
    const before = lacked.length ? await rows.readRow(db, t, pk) : null;
    if (await rows.isDirty(db, t, pk)) {
      const local = await rowHash(await rows.readRow(db, t, pk));
      if (rows.isLocalChange(state, local)) return void (await rows.markAhead(db, t, pk, c.rev)); // the push merges it
      await rows.clearIfUnchanged(db, t, pk, local); // only the mark a pull or push left behind
    }
    try {
      if (!row) {
        await clearCascadeMarks(t, pk);
        await rows.deleteIfClean(db, t, pk, edges);
      } else {
        // Another device's doc replaces this one's: its version history keeps this one when due, as a save here does.
        if (t.name === 'object_docs') await versions.beforeWrite(String(pk[0]), String(row.doc));
        await rows.upsertIfClean(db, t, cols, pk, row);
      }
    } catch (e) {
      // A constraint is this row's problem; anything else stops the pull before the cursor moves.
      // SQLite says "… constraint failed" through better-sqlite3 and Tauri alike.
      if (!/constraint failed/i.test(String(e))) throw e;
      // A delete only breaks a foreign key: a row here still references this one (e.g. a note made under a type
      // deleted elsewhere). The row is kept and goes back over the tombstone, update wins (R12).
      if (!row && /foreign key/i.test(String(e))) return void (await keep(c));
      return 'constraint';
    }
    // Applied as pulled: the row holds the entry's columns, and the ones it lacks are still what they were. If not, it
    // was edited locally meanwhile (the guarded write skipped it, or a write came after): the push merges it. A delete
    // skipped for an edited cascade child keeps the row unedited, so it is marked too, to go back over the tombstone.
    const after = await rows.readRow(db, t, pk);
    if (!rows.holds(after, row && before ? { ...rows.pickColumns(before, lacked), ...row } : row)) {
      return void (await (row ? rows.markAhead(db, t, pk, c.rev) : keep(c)));
    }
    // Agreed on the row as it stands here, so it never echoes back. The base also keeps the newer columns this device
    // carries in its pushes and merges (spec §8): the entry's, and those it lacks, which it left unchanged.
    await rows.setSyncState(db, t, pk, {
      rev: c.rev,
      hash: await rowHash(after),
      base: rows.baseOf(t, after && { ...rows.carriedKeys(state, cols), ...c.unknown, ...after }),
    });
    if (t.name === 'object_docs' && row) await versions.noteWriter(String(pk[0]), c.device, String(row.updated_at));
    applied.push({ tbl: t.name, pk });
    report.applied += 1;
  }

  /** Keeps a row a pulled delete would remove: dirty and server-ahead, so the push brings it back (R12, R13). */
  async function keep(c: Incoming): Promise<void> {
    const state = await rows.getSyncState(db, c.t, c.pk);
    if (state && state.rev >= c.rev) return;
    await rows.markDirty(db, c.t, c.pk);
    await rows.markAhead(db, c.t, c.pk, c.rev);
  }

  /** R18: a cascaded child's tombstone waits while the child and its parent are both still here, with no delete of
   *  the parent in this pull: that delete may yet lose, and then the child comes back. */
  async function waitsForParent(c: Incoming): Promise<boolean> {
    if (!c.cascadeOf) return false;
    const state = await rows.getSyncState(db, c.t, c.pk);
    if (state && state.rev >= c.rev) return false;
    return !!(await rows.readRow(db, c.t, c.pk)) && !!(await rows.readRow(db, c.cascadeOf.t, c.cascadeOf.pk));
  }

  /** R12. A parent's delete is skipped while a row it would cascade to holds a local change, and a cascaded
   *  child's tombstone follows its parent: applied with it, kept with it, or held until it comes (R18).
   *  `deletes` come children first. */
  async function applyDeletes(deletes: Incoming[]): Promise<void> {
    const fates = new Map<string, boolean[]>(); // a local child row → does each pulled delete over it apply?
    const keptParents = new Set<string>();
    for (const d of deletes) {
      if (!edges.some((e) => e.parent === d.t)) continue;
      const local = await rows.readRow(db, d.t, d.pk);
      const state = await rows.getSyncState(db, d.t, d.pk);
      if (!local || (state && state.rev >= d.rev)) continue;
      const kids = await rows.cascadedRows(db, edges, d.t, local);
      let kidChanged = false;
      for (const k of kids) kidChanged = (await hasLocalChange(k.t, k.pk, k.row)) || kidChanged;
      const applies = !kidChanged && !(await hasLocalChange(d.t, d.pk, local));
      if (kidChanged) keptParents.add(keyOf(d.t, d.pk));
      for (const k of kids) fates.set(keyOf(k.t, k.pk), [...(fates.get(keyOf(k.t, k.pk)) ?? []), applies]);
    }
    for (const c of deletes) {
      const parents = fates.get(keyOf(c.t, c.pk));
      if (keptParents.has(keyOf(c.t, c.pk)) || (parents && !parents.includes(true))) await keep(c);
      else if (!parents && (await waitsForParent(c))) held.push(c.rowId);
      else if ((await apply(c)) === 'constraint') report.unapplied.push(c.rowId);
    }
  }

  return { applied, held, apply, applyDeletes };
}
