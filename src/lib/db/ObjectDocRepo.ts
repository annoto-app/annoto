import type { SqlClient } from './SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';
import { nowIso } from './ids';
import { parseDoc } from '../editor/docShape';

export interface ObjectDocRepo {
  get(objectId: string): Promise<ProseMirrorJSON | null>;
  save(objectId: string, doc: ProseMirrorJSON): Promise<void>;
  delete(objectId: string): Promise<void>;
  all(): Promise<{ objectId: string; doc: ProseMirrorJSON }[]>;
  /** The docs of these objects, in one query; a missing or malformed one is left out. */
  getMany(objectIds: string[]): Promise<{ objectId: string; doc: ProseMirrorJSON }[]>;
  /** The docs whose text holds `text` (an object id: the notes that link to it). */
  mentioning(text: string): Promise<{ objectId: string; doc: ProseMirrorJSON }[]>;
  /** objectId → when its document was last saved. */
  updatedAtAll(): Promise<Record<string, string>>;
}

/** A malformed doc reads as missing, so no walker (a heal at boot, the editor) ever meets it. */
const parse = (raw: string): ProseMirrorJSON | null => parseDoc(raw);
const parsed = (rows: { object_id: string; doc: string }[]): { objectId: string; doc: ProseMirrorJSON }[] =>
  rows.flatMap((r) => {
    const doc = parse(r.doc);
    return doc ? [{ objectId: r.object_id, doc }] : [];
  });

export function createObjectDocRepo(db: SqlClient): ObjectDocRepo {
  return {
    async get(objectId) {
      const rows = await db.select<{ doc: string }>('SELECT doc FROM object_docs WHERE object_id = ?', [objectId]);
      return rows.length ? parse(rows[0].doc) : null;
    },
    // An unchanged doc (the editor saves on every blur) keeps its edit time, which the Home reads as activity.
    async save(objectId, doc) {
      await db.execute(
        `INSERT INTO object_docs (object_id, doc, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(object_id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at
         WHERE object_docs.doc IS NOT excluded.doc`,
        [objectId, JSON.stringify(doc), nowIso()],
      );
    },
    async delete(objectId) {
      await db.execute('DELETE FROM object_docs WHERE object_id = ?', [objectId]);
    },
    async updatedAtAll() {
      const rows = await db.select<{ object_id: string; updated_at: string }>('SELECT object_id, updated_at FROM object_docs');
      return Object.fromEntries(rows.map((r) => [r.object_id, r.updated_at]));
    },
    async all() {
      return parsed(await db.select<{ object_id: string; doc: string }>('SELECT object_id, doc FROM object_docs'));
    },
    async getMany(objectIds) {
      if (!objectIds.length) return [];
      const marks = objectIds.map(() => '?').join(', ');
      return parsed(await db.select<{ object_id: string; doc: string }>(`SELECT object_id, doc FROM object_docs WHERE object_id IN (${marks})`, objectIds));
    },
    async mentioning(text) {
      return parsed(await db.select<{ object_id: string; doc: string }>('SELECT object_id, doc FROM object_docs WHERE instr(doc, ?) > 0', [text]));
    },
  };
}
