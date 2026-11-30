import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';
import { createBlockRepo } from './BlockRepo';
import { paragraphDoc } from '../editor/content';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const pageTypeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
  const obj = await createObjectRepo(db).create({ typeId: pageTypeId });
  return { db, repo: createBlockRepo(db), objectId: obj.id };
}

const para = (t: string) => ({ doc: paragraphDoc(t) });

describe('BlockRepo create + findByObject + update', () => {
  it('creates a paragraph block with content', async () => {
    const { repo, objectId } = await setup();
    const b = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('hi') });
    expect(b.objectId).toBe(objectId);
    expect(b.type).toBe('paragraph');
    expect(b.content.doc).toEqual(paragraphDoc('hi'));
  });

  it('creates with an explicit type', async () => {
    const { repo, objectId } = await setup();
    const b = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, type: 'quote', content: para('q') });
    expect(b.type).toBe('quote');
  });

  it('orders sibling blocks by position', async () => {
    const { repo, objectId } = await setup();
    const a = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('A') });
    await repo.create({ objectId, parentBlockId: null, afterBlockId: a.id, content: para('B') });
    await repo.create({ objectId, parentBlockId: null, afterBlockId: a.id, content: para('A2') });
    const blocks = await repo.findByObject(objectId);
    expect(blocks.map((x) => x.content.doc.content?.[0].content?.[0].text)).toEqual(['A', 'A2', 'B']);
  });

  it('keeps positions distinct under heavy same-slot insertion (GH #34 float floor)', async () => {
    const { repo, objectId } = await setup();
    const a = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('A') });
    // Each insert lands between `a` and the previous insert, halving the gap.
    // Past ~52 inserts the float midpoint collapses; the renumber fallback must
    // restore spacing so no two blocks ever share a position.
    for (let i = 0; i < 90; i++) {
      await repo.create({ objectId, parentBlockId: null, afterBlockId: a.id });
    }
    const positions = (await repo.findByObject(objectId)).map((b) => b.position);
    expect(new Set(positions).size).toBe(positions.length);
  });

  it('updates block content', async () => {
    const { repo, objectId } = await setup();
    const b = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('x') });
    const updated = await repo.update(b.id, { content: para('y') });
    expect(updated.content.doc).toEqual(paragraphDoc('y'));
  });

  it('updates block type and attrs', async () => {
    const { repo, objectId } = await setup();
    const b = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('h') });
    const updated = await repo.update(b.id, { type: 'heading', attrs: { level: 2 } });
    expect(updated.type).toBe('heading');
    expect(updated.content.attrs?.level).toBe(2);
  });

  it('reads a legacy { text } row as a paragraph block', async () => {
    const { db, repo, objectId } = await setup();
    await db.execute(
      `INSERT INTO blocks (id, object_id, parent_block_id, position, type, content, created_at, updated_at)
       VALUES (?, ?, NULL, 1, 'text', ?, ?, ?)`,
      ['legacy1', objectId, JSON.stringify({ text: 'old' }), '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'],
    );
    const blocks = await repo.findByObject(objectId);
    const legacy = blocks.find((b) => b.id === 'legacy1')!;
    expect(legacy.type).toBe('paragraph');
    expect(legacy.content.doc).toEqual(paragraphDoc('old'));
  });
});

describe('BlockRepo reorder/move/delete', () => {
  it('reorder moves a block after another sibling', async () => {
    const { repo, objectId } = await setup();
    const a = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('A') });
    const b = await repo.create({ objectId, parentBlockId: null, afterBlockId: a.id, content: para('B') });
    const c = await repo.create({ objectId, parentBlockId: null, afterBlockId: b.id, content: para('C') });
    await repo.reorder(c.id, a.id);
    const order = (await repo.findByObject(objectId)).map((x) => x.content.doc.content?.[0].content?.[0].text);
    expect(order).toEqual(['A', 'C', 'B']);
  });

  it('move nests a block under a new parent', async () => {
    const { repo, objectId } = await setup();
    const parent = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('P') });
    const child = await repo.create({ objectId, parentBlockId: null, afterBlockId: parent.id, content: para('C') });
    await repo.move(child.id, parent.id, null);
    const moved = (await repo.findByObject(objectId)).find((x) => x.id === child.id);
    expect(moved?.parentBlockId).toBe(parent.id);
  });

  it('deleting a parent cascades to its descendants', async () => {
    const { db, repo, objectId } = await setup();
    const parent = await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('P') });
    await repo.create({ objectId, parentBlockId: parent.id, afterBlockId: null, content: para('child') });
    await repo.delete(parent.id);
    const remaining = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM blocks', []);
    expect(remaining[0].c).toBe(0);
  });

  it('deleting an object cascades to its blocks', async () => {
    const { db, repo, objectId } = await setup();
    await repo.create({ objectId, parentBlockId: null, afterBlockId: null, content: para('A') });
    await db.execute('DELETE FROM objects WHERE id = ?', [objectId]);
    const remaining = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM blocks', []);
    expect(remaining[0].c).toBe(0);
  });
});
