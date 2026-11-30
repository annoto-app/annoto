import type { SqlClient } from './SqlClient';
import type { AnnotoObject, Tag } from '../../types/domain';
import { mapRow, type ObjectRow } from './ObjectRepo';
import { newId, nowIso } from './ids';

interface TagRow {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
}

function mapTag(r: TagRow): Tag {
  return { id: r.id, name: r.name, color: r.color, createdAt: r.created_at };
}

export interface TagRepo {
  listAll(): Promise<Tag[]>;
  findOrCreate(name: string): Promise<Tag>;
  tagsForObject(objectId: string): Promise<Tag[]>;
  addTag(objectId: string, tagId: string): Promise<void>;
  removeTag(objectId: string, tagId: string): Promise<void>;
  objectsWithTag(tagId: string): Promise<AnnotoObject[]>;
  /** Bulk membership map: object id -> tag names. One query; for the collections engine. */
  allMemberships(): Promise<Map<string, string[]>>;
  rename(id: string, name: string): Promise<void>;
  setColor(id: string, color: string | null): Promise<void>;
  remove(id: string): Promise<void>;
  merge(sourceId: string, targetId: string): Promise<void>;
}

export function createTagRepo(db: SqlClient): TagRepo {
  async function requireTag(id: string): Promise<void> {
    const rows = await db.select<TagRow>('SELECT id FROM tags WHERE id = ?', [id]);
    if (!rows.length) throw new Error(`Tag not found: ${id}`);
  }

  return {
    async listAll() {
      const rows = await db.select<TagRow>('SELECT * FROM tags ORDER BY name');
      return rows.map(mapTag);
    },
    async findOrCreate(name) {
      const n = name.trim();
      if (!n) throw new Error('Tag name is required');
      const existing = await db.select<TagRow>('SELECT * FROM tags WHERE name = ? COLLATE NOCASE', [n]);
      if (existing.length) return mapTag(existing[0]);
      const id = newId();
      const ts = nowIso();
      await db.execute('INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)', [id, n, ts]);
      return { id, name: n, color: null, createdAt: ts };
    },
    async tagsForObject(objectId) {
      const rows = await db.select<TagRow>(
        `SELECT t.* FROM tags t JOIN object_tags ot ON ot.tag_id = t.id WHERE ot.object_id = ? ORDER BY t.name`,
        [objectId],
      );
      return rows.map(mapTag);
    },
    async addTag(objectId, tagId) {
      await db.execute('INSERT OR IGNORE INTO object_tags (object_id, tag_id) VALUES (?, ?)', [objectId, tagId]);
    },
    async removeTag(objectId, tagId) {
      await db.execute('DELETE FROM object_tags WHERE object_id = ? AND tag_id = ?', [objectId, tagId]);
    },
    async objectsWithTag(tagId) {
      const rows = await db.select<ObjectRow>(
        `SELECT o.* FROM objects o JOIN object_tags ot ON ot.object_id = o.id WHERE ot.tag_id = ? ORDER BY o.title`,
        [tagId],
      );
      return rows.map(mapRow);
    },
    async allMemberships() {
      const rows = await db.select<{ object_id: string; name: string }>(
        `SELECT ot.object_id, t.name FROM object_tags ot JOIN tags t ON t.id = ot.tag_id ORDER BY t.name`,
      );
      const map = new Map<string, string[]>();
      for (const r of rows) {
        const arr = map.get(r.object_id);
        if (arr) arr.push(r.name);
        else map.set(r.object_id, [r.name]);
      }
      return map;
    },
    async rename(id, name) {
      await requireTag(id);
      const n = name.trim();
      if (!n) throw new Error('Tag name is required');
      const clash = await db.select<TagRow>(
        'SELECT * FROM tags WHERE name = ? COLLATE NOCASE AND id != ?',
        [n, id],
      );
      if (clash.length) throw new Error(`A tag named "${n}" already exists — merge instead`);
      await db.execute('UPDATE tags SET name = ? WHERE id = ?', [n, id]);
    },
    async setColor(id, color) {
      await requireTag(id);
      await db.execute('UPDATE tags SET color = ? WHERE id = ?', [color, id]);
    },
    async remove(id) {
      await requireTag(id);
      await db.execute('DELETE FROM tags WHERE id = ?', [id]);
    },
    async merge(sourceId, targetId) {
      if (sourceId === targetId) throw new Error('Cannot merge a tag into itself');
      await requireTag(sourceId);
      await requireTag(targetId);
      // Three steps without a transaction — consistent with LinkRepo/RelationRepo convention.
      // INSERT OR IGNORE makes step 1 idempotent, so a retry after partial failure is safe.
      await db.execute(
        `INSERT OR IGNORE INTO object_tags (object_id, tag_id)
         SELECT object_id, ? FROM object_tags WHERE tag_id = ?`,
        [targetId, sourceId],
      );
      await db.execute('DELETE FROM object_tags WHERE tag_id = ?', [sourceId]);
      await db.execute('DELETE FROM tags WHERE id = ?', [sourceId]);
    },
  };
}
