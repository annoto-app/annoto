import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';
import { createRelationRepo } from './RelationRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const pageTypeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
  const objects = createObjectRepo(db);
  const src = await objects.create({ typeId: pageTypeId, title: 'Meeting' });
  const a = await objects.create({ typeId: pageTypeId, title: 'Alice' });
  const b = await objects.create({ typeId: pageTypeId, title: 'Bob' });
  return { db, relations: createRelationRepo(db), src, a, b };
}

describe('RelationRepo', () => {
  it('syncForObject issues no raw transaction statements (BEGIN via the pooled tauri-plugin-sql backend strands an open txn and wedges every write)', async () => {
    const { db, src, a } = await setup();
    const sent: string[] = [];
    const recording = {
      execute: (sql: string, params?: unknown[]) => {
        sent.push(sql);
        return db.execute(sql, params);
      },
      select: <T>(sql: string, params?: unknown[]) => db.select<T>(sql, params),
    };
    await createRelationRepo(recording).syncForObject({
      sourceObjectId: src.id,
      edges: [{ sourcePropertyId: 'p1', targetId: a.id }],
    });
    expect(sent.filter((s) => /^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(s))).toEqual([]);
  });

  it('syncForObject inserts an edge per (property, target) and findIncoming returns sources', async () => {
    const { relations, src, a, b } = await setup();
    await relations.syncForObject({
      sourceObjectId: src.id,
      edges: [
        { sourcePropertyId: 'p1', targetId: a.id },
        { sourcePropertyId: 'p1', targetId: b.id },
      ],
    });
    const incomingA = await relations.findIncoming(a.id);
    expect(incomingA).toEqual([
      { sourceObjectId: src.id, sourceObjectTitle: 'Meeting', sourcePropertyId: 'p1' },
    ]);
    expect(await relations.findIncoming(b.id)).toHaveLength(1);
  });

  it('syncForObject replaces all prior edges for the source', async () => {
    const { relations, src, a, b } = await setup();
    await relations.syncForObject({ sourceObjectId: src.id, edges: [{ sourcePropertyId: 'p1', targetId: a.id }] });
    await relations.syncForObject({ sourceObjectId: src.id, edges: [{ sourcePropertyId: 'p1', targetId: b.id }] });
    expect(await relations.findIncoming(a.id)).toHaveLength(0);
    expect(await relations.findIncoming(b.id)).toHaveLength(1);
  });

  it('clearing edges removes all incoming for the source', async () => {
    const { relations, src, a } = await setup();
    await relations.syncForObject({ sourceObjectId: src.id, edges: [{ sourcePropertyId: 'p1', targetId: a.id }] });
    await relations.syncForObject({ sourceObjectId: src.id, edges: [] });
    expect(await relations.findIncoming(a.id)).toHaveLength(0);
  });

  it('deleting the target object cascades the relation away', async () => {
    const { db, relations, src, a } = await setup();
    await relations.syncForObject({ sourceObjectId: src.id, edges: [{ sourcePropertyId: 'p1', targetId: a.id }] });
    await db.execute('DELETE FROM objects WHERE id = ?', [a.id]);
    const rows = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM relations', []);
    expect(rows[0].c).toBe(0);
  });

  it('deleting the source object cascades its relations away', async () => {
    const { db, relations, src, a } = await setup();
    await relations.syncForObject({ sourceObjectId: src.id, edges: [{ sourcePropertyId: 'p1', targetId: a.id }] });
    await db.execute('DELETE FROM objects WHERE id = ?', [src.id]);
    expect(await relations.findIncoming(a.id)).toHaveLength(0);
  });
  it('an edge to a deleted object is skipped, not a foreign key error', async () => {
    const { db, relations, src, a, b } = await setup();
    await db.execute('DELETE FROM objects WHERE id = ?', [a.id]); // its id stays in the property that named it
    await relations.syncForObject({ sourceObjectId: src.id, edges: [{ sourcePropertyId: 'p1', targetId: a.id }, { sourcePropertyId: 'p1', targetId: b.id }] });
    expect((await relations.findIncoming(b.id)).map((r) => r.sourceObjectId)).toEqual([src.id]);
    expect(await db.select('SELECT * FROM relations WHERE target_object_id = ?', [a.id])).toEqual([]);
  });
});
