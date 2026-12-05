import { selectIn, type SqlClient } from './SqlClient';
import type { AnnotoObject } from '../../types/domain';
import { newId, nowIso } from './ids';

export interface ObjectRow {
  id: string;
  type_id: string;
  title: string;
  properties: string | null;
  inbox: number;
  created_at: string;
  updated_at: string;
  favorite_position?: number | null;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function mapRow(r: ObjectRow): AnnotoObject {
  return {
    id: r.id,
    typeId: r.type_id,
    title: r.title,
    properties: r.properties ? (JSON.parse(r.properties) as Record<string, unknown>) : null,
    inbox: !!r.inbox,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    favoritePosition: r.favorite_position ?? null,
  };
}

export interface ObjectRepo {
  findAll(): Promise<AnnotoObject[]>;
  findById(id: string): Promise<AnnotoObject | null>;
  /** Titles of the objects among `ids` that exist here. */
  titles(ids: readonly string[]): Promise<Map<string, string>>;
  searchByTitle(query: string, limit: number): Promise<AnnotoObject[]>;
  /** `createdAt`: when it was made elsewhere (an imported note); now when left out. */
  create(input: { id?: string; typeId: string; title?: string; inbox?: boolean; createdAt?: string }): Promise<AnnotoObject>;
  update(id: string, patch: { title?: string; properties?: Record<string, unknown>; typeId?: string; inbox?: boolean }): Promise<AnnotoObject>;
  delete(id: string): Promise<void>;
  /** Stars (a position) or unstars (null) an object. Not an edit of the object: updated_at stays. */
  setFavoritePosition(id: string, position: number | null): Promise<void>;
}

export function createObjectRepo(db: SqlClient): ObjectRepo {
  async function requireById(id: string): Promise<AnnotoObject> {
    const rows = await db.select<ObjectRow>('SELECT * FROM objects WHERE id = ?', [id]);
    if (!rows.length) throw new Error(`Object not found: ${id}`);
    return mapRow(rows[0]);
  }
  return {
    async findAll() {
      const rows = await db.select<ObjectRow>(
        'SELECT * FROM objects ORDER BY created_at DESC, rowid DESC',
      );
      return rows.map(mapRow);
    },
    async findById(id) {
      const rows = await db.select<ObjectRow>('SELECT * FROM objects WHERE id = ?', [id]);
      return rows.length ? mapRow(rows[0]) : null;
    },
    async titles(ids) {
      const rows = await selectIn<{ id: string; title: string }>(db, 'SELECT id, title FROM objects WHERE id IN (?)', [...new Set(ids)]);
      return new Map(rows.map((r) => [r.id, r.title]));
    },
    async searchByTitle(query, limit) {
      const rows = await db.select<ObjectRow>(
        `SELECT * FROM objects WHERE title LIKE ? ESCAPE '\\' ORDER BY title LIMIT ?`,
        [`%${escapeLike(query)}%`, limit],
      );
      return rows.map(mapRow);
    },
    async create({ id = newId(), typeId, title = '', inbox = false, createdAt }) {
      const ts = nowIso();
      await db.execute(
        `INSERT INTO objects (id, type_id, title, properties, inbox, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?)`,
        [id, typeId, title, inbox ? 1 : 0, createdAt ?? ts, ts],
      );
      return requireById(id);
    },
    async update(id, patch) {
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (patch.title !== undefined) {
        sets.push('title = ?');
        vals.push(patch.title);
      }
      if (patch.typeId !== undefined) {
        sets.push('type_id = ?');
        vals.push(patch.typeId);
      }
      if (patch.properties !== undefined) {
        const isEmpty = Object.keys(patch.properties).length === 0;
        sets.push('properties = ?');
        vals.push(isEmpty ? null : JSON.stringify(patch.properties));
      }
      if (patch.inbox !== undefined) {
        sets.push('inbox = ?');
        vals.push(patch.inbox ? 1 : 0);
      }
      if (sets.length) {
        sets.push('updated_at = ?');
        vals.push(nowIso());
        await db.execute(`UPDATE objects SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
      }
      return requireById(id);
    },
    async delete(id) {
      await db.execute('DELETE FROM objects WHERE id = ?', [id]);
    },
    async setFavoritePosition(id, position) {
      await db.execute('UPDATE objects SET favorite_position = ? WHERE id = ?', [position, id]);
    },
  };
}
