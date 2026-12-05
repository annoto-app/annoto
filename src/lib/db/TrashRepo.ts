import type { SqlClient } from './SqlClient';
import type { ObjectRow } from './ObjectRepo';
import { nowIso } from './ids';

/** How long a deleted object stays in the Trash before it goes for good. */
export const TRASH_DAYS = 30;

/** A deleted object, kept on this device until it is restored, deleted for good, or its time runs out. */
export interface TrashEntry {
  /** The object's own id: a restore brings it back under it, so links to it work again. */
  id: string;
  title: string;
  typeId: string;
  deletedAt: string;
}

/** What a restore needs to put the object back as it was. Links, relations and the search index are rebuilt from it. */
interface Snapshot {
  object: ObjectRow;
  doc: string | null;
  tagIds: string[];
}

/** 'exists': an object with the same id is back already (a sync brought it, or a restore was cut short). */
export type RestoreResult = 'restored' | 'exists' | 'missing';

export interface TrashRepo {
  /** Newest first. */
  list(): Promise<TrashEntry[]>;
  /** Keeps the object, its doc, its tags and a copy of `attachmentIds`, then deletes the object (its doc, tags, links
   *  and relations go with it). Null when there is no such object. The caller deletes the attachments no note uses. */
  moveToTrash(objectId: string, attachmentIds: readonly string[]): Promise<TrashEntry | null>;
  /** Puts the object, its doc, its tags and its attachments back. A type deleted since falls back to `fallbackTypeId`;
   *  a tag deleted since stays off. The caller rebuilds links, relations and search. */
  restore(objectId: string, fallbackTypeId: string): Promise<RestoreResult>;
  /** Deletes these entries for good, with their attachments. */
  purge(objectIds: readonly string[]): Promise<void>;
  /** Deletes for good what was deleted before `cutoffIso`. */
  purgeBefore(cutoffIso: string): Promise<void>;
}

interface TrashRow {
  object_id: string;
  title: string;
  type_id: string;
  deleted_at: string;
}

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export function createTrashRepo(db: SqlClient): TrashRepo {
  const purge = async (ids: readonly string[]) => {
    if (ids.length === 0) return;
    const list = placeholders(ids.length);
    await db.execute(`DELETE FROM trash_attachments WHERE object_id IN (${list})`, [...ids]);
    await db.execute(`DELETE FROM trash WHERE object_id IN (${list})`, [...ids]);
    // The audio and images leave the file, as AttachmentRepo.remove does.
    await db.execute('PRAGMA incremental_vacuum');
  };

  return {
    async list() {
      const rows = await db.select<TrashRow>('SELECT object_id, title, type_id, deleted_at FROM trash ORDER BY deleted_at DESC, rowid DESC');
      return rows.map((r) => ({ id: r.object_id, title: r.title, typeId: r.type_id, deletedAt: r.deleted_at }));
    },

    async moveToTrash(objectId, attachmentIds) {
      const [object] = await db.select<ObjectRow>('SELECT * FROM objects WHERE id = ?', [objectId]);
      if (!object) return null;
      const [doc] = await db.select<{ doc: string }>('SELECT doc FROM object_docs WHERE object_id = ?', [objectId]);
      const tags = await db.select<{ tag_id: string }>('SELECT tag_id FROM object_tags WHERE object_id = ?', [objectId]);
      const snapshot: Snapshot = { object, doc: doc?.doc ?? null, tagIds: tags.map((t) => t.tag_id) };
      const deletedAt = nowIso();
      // The copy first: a crash before the delete leaves the object where it was, never lost.
      await db.execute(
        `INSERT OR REPLACE INTO trash (object_id, title, type_id, deleted_at, snapshot) VALUES (?, ?, ?, ?, ?)`,
        [objectId, object.title, object.type_id, deletedAt, JSON.stringify(snapshot)],
      );
      await db.execute('DELETE FROM trash_attachments WHERE object_id = ?', [objectId]);
      if (attachmentIds.length > 0) {
        // Copied inside SQLite: a recording's bytes never pass through the page.
        await db.execute(
          `INSERT INTO trash_attachments (object_id, id, name, mime, size, data, created_at)
           SELECT ?, id, name, mime, size, data, created_at FROM attachments WHERE id IN (${placeholders(attachmentIds.length)})`,
          [objectId, ...attachmentIds],
        );
      }
      await db.execute('DELETE FROM objects WHERE id = ?', [objectId]);
      return { id: objectId, title: object.title, typeId: object.type_id, deletedAt };
    },

    async restore(objectId, fallbackTypeId) {
      const [row] = await db.select<{ snapshot: string }>('SELECT snapshot FROM trash WHERE object_id = ?', [objectId]);
      if (!row) return 'missing';
      if ((await db.select('SELECT 1 FROM objects WHERE id = ?', [objectId])).length > 0) return 'exists';
      const { object, doc, tagIds } = JSON.parse(row.snapshot) as Snapshot;
      const typeExists = (await db.select('SELECT 1 FROM object_types WHERE id = ?', [object.type_id])).length > 0;
      const now = nowIso();
      // Every column it had that the table still has (a favorite's place too), edited now: a device that saw the delete
      // takes the object back on its next sync.
      const values: Record<string, unknown> = { ...object, type_id: typeExists ? object.type_id : fallbackTypeId, updated_at: now };
      const columns = (await db.select<{ name: string }>("SELECT name FROM pragma_table_info('objects')"))
        .map((c) => c.name)
        .filter((c) => c in values);
      await db.execute(
        `INSERT INTO objects (${columns.join(', ')}) VALUES (${placeholders(columns.length)})`,
        columns.map((c) => values[c]),
      );
      if (doc !== null) await db.execute('INSERT INTO object_docs (object_id, doc, updated_at) VALUES (?, ?, ?)', [objectId, doc, now]);
      if (tagIds.length > 0) {
        await db.execute(
          `INSERT OR IGNORE INTO object_tags (object_id, tag_id) SELECT ?, id FROM tags WHERE id IN (${placeholders(tagIds.length)})`,
          [objectId, ...tagIds],
        );
      }
      // An attachment another note still had never left; the rest come back.
      await db.execute(
        `INSERT OR IGNORE INTO attachments (id, name, mime, size, data, created_at)
         SELECT id, name, mime, size, data, created_at FROM trash_attachments WHERE object_id = ?`,
        [objectId],
      );
      await purge([objectId]);
      return 'restored';
    },

    purge,

    async purgeBefore(cutoffIso) {
      const rows = await db.select<{ object_id: string }>('SELECT object_id FROM trash WHERE deleted_at < ?', [cutoffIso]);
      await purge(rows.map((r) => r.object_id));
    },
  };
}

/** At start: what has been in the Trash for TRASH_DAYS goes for good. */
export async function purgeExpiredTrash(db: SqlClient, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - TRASH_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await createTrashRepo(db).purgeBefore(cutoff);
}
