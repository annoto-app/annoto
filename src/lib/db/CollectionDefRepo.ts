import type { SqlClient } from './SqlClient';
import { newId, nowIso } from './ids';
import { withIds } from '../collections/treeOps';
import type { CollectionDef, FilterTree, SourceDef, ViewDef } from '../collections/types';

interface Row {
  id: string; name: string; icon: string | null; color: string | null;
  source: string; filter: string; views: string;
  owner_type_id: string | null; created_at: string;
}

export interface NewCollectionDef {
  id?: string;
  name: string;
  icon: string | null;
  color: string | null;
  source: SourceDef;
  filter: FilterTree;
  views: ViewDef[];
  ownerTypeId?: string | null;
}

function mapRow(r: Row): CollectionDef {
  return {
    id: r.id, name: r.name, icon: r.icon, color: r.color,
    source: JSON.parse(r.source) as SourceDef,
    filter: withIds(JSON.parse(r.filter) as FilterTree),
    views: JSON.parse(r.views) as ViewDef[],
  };
}

export interface CollectionDefRepo {
  listAll(): Promise<CollectionDef[]>;
  listByOwnerType(ownerTypeId: string): Promise<CollectionDef[]>;
  findById(id: string): Promise<CollectionDef | null>;
  create(input: NewCollectionDef): Promise<CollectionDef>;
  update(id: string, patch: Partial<Pick<CollectionDef, 'name' | 'icon' | 'color' | 'source' | 'filter' | 'views'>>): Promise<void>;
  /** Removes the def; resolves to what it removed (create() puts it back, same id and owner, for Undo), or null. */
  delete(id: string): Promise<RemovedCollectionDef | null>;
  /** Delete every owner-scoped def belonging to `ownerTypeId` (cleanup when a type is deleted). */
  deleteByOwnerType(ownerTypeId: string): Promise<void>;
}

/** A deleted def as create() takes it back. */
export type RemovedCollectionDef = NewCollectionDef & { id: string };

export function createCollectionDefRepo(db: SqlClient): CollectionDefRepo {
  return {
    async listAll() {
      const rows = await db.select<Row>('SELECT * FROM collection_defs WHERE owner_type_id IS NULL ORDER BY name COLLATE NOCASE');
      return rows.map(mapRow);
    },
    async listByOwnerType(ownerTypeId) {
      const rows = await db.select<Row>('SELECT * FROM collection_defs WHERE owner_type_id = ? ORDER BY name COLLATE NOCASE', [ownerTypeId]);
      return rows.map(mapRow);
    },
    async findById(id) {
      const rows = await db.select<Row>('SELECT * FROM collection_defs WHERE id = ?', [id]);
      return rows.length ? mapRow(rows[0]) : null;
    },
    async create(input) {
      const id = input.id ?? newId();
      const ts = nowIso();
      await db.execute(
        'INSERT INTO collection_defs (id,name,icon,color,source,filter,views,owner_type_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [id, input.name, input.icon, input.color, JSON.stringify(input.source),
          JSON.stringify(input.filter), JSON.stringify(input.views), input.ownerTypeId ?? null, ts],
      );
      return { id, name: input.name, icon: input.icon, color: input.color, source: input.source, filter: input.filter, views: input.views };
    },
    async update(id, patch) {
      const sets: string[] = [];
      const args: unknown[] = [];
      if (patch.name !== undefined) { sets.push('name = ?'); args.push(patch.name); }
      if (patch.icon !== undefined) { sets.push('icon = ?'); args.push(patch.icon); }
      if (patch.color !== undefined) { sets.push('color = ?'); args.push(patch.color); }
      if (patch.source !== undefined) { sets.push('source = ?'); args.push(JSON.stringify(patch.source)); }
      if (patch.filter !== undefined) { sets.push('filter = ?'); args.push(JSON.stringify(patch.filter)); }
      if (patch.views !== undefined) { sets.push('views = ?'); args.push(JSON.stringify(patch.views)); }
      if (!sets.length) return;
      args.push(id);
      await db.execute(`UPDATE collection_defs SET ${sets.join(', ')} WHERE id = ?`, args);
    },
    async delete(id) {
      const rows = await db.select<Row>('SELECT * FROM collection_defs WHERE id = ?', [id]);
      if (!rows.length) return null;
      await db.execute('DELETE FROM collection_defs WHERE id = ?', [id]);
      return { ...mapRow(rows[0]), ownerTypeId: rows[0].owner_type_id };
    },
    async deleteByOwnerType(ownerTypeId) {
      await db.execute('DELETE FROM collection_defs WHERE owner_type_id = ?', [ownerTypeId]);
    },
  };
}
