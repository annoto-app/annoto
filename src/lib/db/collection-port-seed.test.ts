import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createCollectionDefRepo } from './CollectionDefRepo';
import { newId, nowIso } from './ids';
import type { SqlClient } from './SqlClient';

async function seedQuery(db: SqlClient, over: Partial<{ name: string; typeIds: string[]; filters: unknown[]; matchMode: string; viewMode: string; groupBy: string | null; ownerTypeId: string | null }> = {}) {
  const id = newId();
  // Resolve a real type_id from the seeded object_types (Page is always present after runMigrations)
  const types = await db.select<{ id: string }>('SELECT id FROM object_types WHERE name = ? AND is_builtin = 1', ['Page']);
  const realTypeId = types[0]?.id ?? newId();
  const typeIds = over.typeIds ?? [realTypeId];
  await db.execute(
    'INSERT INTO queries (id,name,type_id,type_ids,match_mode,filters,view_mode,group_by,owner_type_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [id, over.name ?? 'Q', typeIds[0], JSON.stringify(typeIds), over.matchMode ?? 'all',
      JSON.stringify(over.filters ?? [{ kind: 'property', propId: 'status', op: 'labelEquals', value: 'Todo' }]),
      over.viewMode ?? 'kanban', over.groupBy ?? 'status', over.ownerTypeId ?? null, nowIso()],
  );
  return id;
}

describe('port queries → collection_defs + seeds', () => {
  it('ports a saved query to a collection_def (kanban→board, group preserved)', async () => {
    const db = createTestClient();
    // create the objects/types/queries tables + columns first:
    await runMigrations(db);
    const qid = await seedQuery(db);
    await runMigrations(db); // re-run: the port picks up the query
    const got = await createCollectionDefRepo(db).findById('q:' + qid);
    expect(got).not.toBeNull();
    // source typeIds should be a non-empty array of strings (the real UUID from object_types)
    expect(got?.source).toMatchObject({ entity: 'object', typeIds: expect.arrayContaining([expect.any(String)]) });
    expect((got?.source as { typeIds: string[] }).typeIds).toHaveLength(1);
    expect(got?.filter.rules[0]).toMatchObject({ prop: 'status', cmp: 'is', value: 'Todo' });
    expect(got?.views[0].surface).toBe('board');
    expect(got?.views[0].group).toEqual(['status']);
  });
  it('port is idempotent (no duplicate q: rows)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const qid = await seedQuery(db, { name: 'Once' });
    await runMigrations(db);
    await runMigrations(db);
    const rows = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM collection_defs WHERE id = ?', ['q:' + qid]);
    expect(rows[0].c).toBe(1);
  });
  it('seeds Inbox and Tasks built-ins exactly once', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const repo = createCollectionDefRepo(db);
    expect((await repo.findById('inbox'))?.name).toBe('Inbox');
    expect((await repo.findById('tasks'))?.source).toEqual({ entity: 'block' });
    const c = await db.select<{ c: number }>("SELECT COUNT(*) AS c FROM collection_defs WHERE id IN ('inbox','tasks')");
    expect(c[0].c).toBe(2);
  });
  it('heals a stale `uncatalogued` inbox filter to `inbox checked`', async () => {
    const db = createTestClient();
    await runMigrations(db);
    // Simulate an older DB whose seeded inbox filter still uses the retired pseudo-prop.
    const stale = JSON.stringify({ id: 'g-inbox', op: 'and', rules: [{ id: 'r-inbox', prop: 'uncatalogued', cmp: 'checked' }] });
    await db.execute("UPDATE collection_defs SET filter = ? WHERE id = 'inbox'", [stale]);
    await runMigrations(db);
    const inbox = await createCollectionDefRepo(db).findById('inbox');
    expect(inbox?.filter.rules[0]).toMatchObject({ prop: 'inbox', cmp: 'checked' });
  });
  it('leaves a user-edited inbox filter untouched (no uncatalogued reference)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const edited = JSON.stringify({ id: 'g-inbox', op: 'and', rules: [{ id: 'r1', prop: 'type', cmp: 'is', value: 'page' }] });
    await db.execute("UPDATE collection_defs SET filter = ? WHERE id = 'inbox'", [edited]);
    await runMigrations(db);
    const inbox = await createCollectionDefRepo(db).findById('inbox');
    expect(inbox?.filter.rules[0]).toMatchObject({ prop: 'type', cmp: 'is', value: 'page' });
  });
  it('heals the pristine seeded `state unchecked` tasks filter to no rules', async () => {
    const db = createTestClient();
    await runMigrations(db);
    // Simulate an older DB whose seeded tasks filter still hides done tasks.
    const stale = JSON.stringify({ id: 'g-tasks', op: 'and', rules: [{ id: 'r-tasks', prop: 'state', cmp: 'unchecked' }] });
    await db.execute("UPDATE collection_defs SET filter = ? WHERE id = 'tasks'", [stale]);
    await runMigrations(db);
    const tasks = await createCollectionDefRepo(db).findById('tasks');
    expect(tasks?.filter.rules).toEqual([]);
  });
  it('leaves a user-edited tasks filter untouched (not the pristine seed)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const edited = JSON.stringify({ id: 'g-tasks', op: 'and', rules: [{ id: 'r-mine', prop: 'state', cmp: 'unchecked' }, { id: 'r2', prop: 'due', cmp: 'is-set' }] });
    await db.execute("UPDATE collection_defs SET filter = ? WHERE id = 'tasks'", [edited]);
    await runMigrations(db);
    const tasks = await createCollectionDefRepo(db).findById('tasks');
    expect(tasks?.filter.rules).toHaveLength(2);
  });
});
