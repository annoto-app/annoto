import type { SqlClient } from './SqlClient';
import { newId, nowIso } from './ids';

/** The device named on a doc a save sets aside before this device syncs: shown as "here". */
export const UNSYNCED_DEVICE = 'local';

export type SyncConflictKind = 'doc' | 'field' | 'kept';
const KINDS: readonly string[] = ['doc', 'field', 'kept'] satisfies SyncConflictKind[];

/** A version a sync merge could not combine and kept aside, or a notice about one (sync_conflicts, written by
 *  lib/sync/resolve.ts). */
export interface SyncConflict {
  id: string;
  /** The object whose doc ('doc') or properties ('field') met another device's edit, or that an edit kept after
   *  another device deleted it ('kept', lib/sync/resolve.ts keptNoticeId). */
  objectId: string;
  kind: SyncConflictKind;
  /** doc: the kept doc's JSON. field: JSON of the kept field values ({ column, key?, lost }[]). kept: '{}'. */
  payload: string;
  /** The device the kept version was written on. */
  device: string;
  createdAt: string;
}

export interface ConflictRepo {
  /** The kept versions of objects and their docs, and the notices over objects, oldest first. */
  forObjects(): Promise<SyncConflict[]>;
  /** Done with a kept version: the delete syncs, so it goes on every device. */
  remove(id: string): Promise<void>;
  /** Sets a doc aside that a save could not merge (the same row a sync merge writes, lib/sync/resolve.ts). */
  keepDoc(objectId: string, doc: string, device: string): Promise<void>;
}

const firstKey = (pk: string): string | null => {
  try {
    const v: unknown = JSON.parse(pk);
    return Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null;
  } catch {
    return null;
  }
};

export function createConflictRepo(db: SqlClient): ConflictRepo {
  return {
    async forObjects() {
      const rows = await db.select<{ id: string; pk: string; kind: string; payload: string; device: string; created_at: string }>(
        "SELECT id, pk, kind, payload, device, created_at FROM sync_conflicts WHERE tbl IN ('objects', 'object_docs') ORDER BY created_at, id",
      );
      return rows.flatMap((r) => {
        const objectId = firstKey(r.pk);
        // A kind a newer Annoto writes is left out, never shown as one of these.
        const kind = KINDS.includes(r.kind) ? (r.kind as SyncConflictKind) : null;
        return objectId && kind ? [{ id: r.id, objectId, kind, payload: r.payload, device: r.device, createdAt: r.created_at }] : [];
      });
    },
    async remove(id) {
      await db.execute('DELETE FROM sync_conflicts WHERE id = ?', [id]);
    },
    async keepDoc(objectId, doc, device) {
      await db.execute(
        "INSERT INTO sync_conflicts(id, tbl, pk, kind, payload, device, created_at) VALUES (?, 'object_docs', ?, 'doc', ?, ?, ?)",
        [newId(), JSON.stringify([objectId]), doc, device, nowIso()],
      );
    },
  };
}
