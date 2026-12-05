import { describe, it, expect, beforeEach } from 'vitest';
import { createTestClient } from './testClient';
import { createCollectionDefRepo } from './CollectionDefRepo';
import type { SqlClient } from './SqlClient';

const DDL = `CREATE TABLE IF NOT EXISTS collection_defs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, color TEXT,
  source TEXT NOT NULL, filter TEXT NOT NULL, views TEXT NOT NULL,
  owner_type_id TEXT, created_at TEXT NOT NULL)`;

let db: SqlClient;
beforeEach(async () => {
  db = createTestClient();
  await db.execute(DDL);
});

const base = {
  name: 'Reading', icon: 'star', color: 'amber',
  source: { entity: 'object' as const, typeIds: ['book'] },
  filter: { id: 'g', op: 'and' as const, rules: [{ id: 'r', prop: 'status', cmp: 'is' as const, value: 'Unread' }] },
  views: [{ id: 'v', name: 'Table', surface: 'table' as const }],
};

describe('CollectionDefRepo', () => {
  it('create + findById round-trips JSON columns', async () => {
    const repo = createCollectionDefRepo(db);
    const c = await repo.create(base);
    const got = await repo.findById(c.id);
    expect(got?.source).toEqual(base.source);
    expect(got?.filter.rules[0]).toMatchObject({ prop: 'status', cmp: 'is', value: 'Unread' });
    expect(got?.views[0].surface).toBe('table');
  });
  it('create honours an explicit id (for seeds/ports)', async () => {
    const repo = createCollectionDefRepo(db);
    const c = await repo.create({ ...base, id: 'fixed' });
    expect(c.id).toBe('fixed');
  });
  it('listAll excludes owned defs; listByOwnerType returns them', async () => {
    const repo = createCollectionDefRepo(db);
    await repo.create({ ...base, name: 'Standalone' });
    await repo.create({ ...base, name: 'Owned', ownerTypeId: 'project' });
    expect((await repo.listAll()).map((c) => c.name)).toEqual(['Standalone']);
    expect((await repo.listByOwnerType('project')).map((c) => c.name)).toEqual(['Owned']);
  });
  it('update patches JSON + scalar fields', async () => {
    const repo = createCollectionDefRepo(db);
    const c = await repo.create(base);
    await repo.update(c.id, { name: 'Read later', views: [{ id: 'v2', name: 'Gallery', surface: 'gallery' }] });
    const got = await repo.findById(c.id);
    expect(got?.name).toBe('Read later');
    expect(got?.views[0].surface).toBe('gallery');
  });
  it('delete removes the row', async () => {
    const repo = createCollectionDefRepo(db);
    const c = await repo.create(base);
    await repo.delete(c.id);
    expect(await repo.findById(c.id)).toBeNull();
  });
  it('delete hands back what it removed, and create puts it back with its id and owner (Undo)', async () => {
    const repo = createCollectionDefRepo(db);
    const c = await repo.create({ ...base, ownerTypeId: 'project' });
    const removed = await repo.delete(c.id);
    expect(removed).toMatchObject({ id: c.id, name: 'Reading', ownerTypeId: 'project' });
    await repo.create(removed!);
    expect(await repo.findById(c.id)).toMatchObject({ name: 'Reading', source: base.source, views: base.views });
    expect((await repo.listByOwnerType('project')).map((d) => d.id)).toEqual([c.id]);
  });
  it('delete of a missing id hands back null', async () => {
    expect(await createCollectionDefRepo(db).delete('nope')).toBeNull();
  });
  it('deleteByOwnerType removes only the matching owner-scoped defs', async () => {
    const repo = createCollectionDefRepo(db);
    const a = await repo.create({ ...base, name: 'Owned A', ownerTypeId: 'project' });
    const b = await repo.create({ ...base, name: 'Owned B', ownerTypeId: 'project' });
    const other = await repo.create({ ...base, name: 'Owned C', ownerTypeId: 'person' });
    const top = await repo.create({ ...base, name: 'Top-level' }); // ownerTypeId null
    await repo.deleteByOwnerType('project');
    expect(await repo.findById(a.id)).toBeNull();
    expect(await repo.findById(b.id)).toBeNull();
    expect(await repo.findById(other.id)).not.toBeNull();
    expect(await repo.findById(top.id)).not.toBeNull();
  });
  it('backfills missing node ids via withIds on read', async () => {
    const repo = createCollectionDefRepo(db);
    await db.execute(
      'INSERT INTO collection_defs (id,name,icon,color,source,filter,views,owner_type_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      ['x', 'Raw', null, null, JSON.stringify(base.source),
        JSON.stringify({ op: 'and', rules: [{ prop: 'status', cmp: 'is', value: 'A' }] }),
        JSON.stringify(base.views), null, '2026-01-01'],
    );
    const got = await repo.findById('x');
    expect(got?.filter.id).toBeTruthy();
    expect((got?.filter.rules[0] as { id: string }).id).toBeTruthy();
  });
});
