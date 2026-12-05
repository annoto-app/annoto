import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectDocRepo } from './ObjectDocRepo';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const types = createObjectTypeRepo(db);
  const objects = createObjectRepo(db);
  const pageType = (await types.findAll()).find((t) => t.name === 'Page')!;
  const obj = await objects.create({ typeId: pageType.id });
  return { repo: createObjectDocRepo(db), objectId: obj.id };
}

describe('ObjectDocRepo', () => {
  it('returns null before any doc is saved', async () => {
    const { repo, objectId } = await setup();
    expect(await repo.get(objectId)).toBeNull();
  });

  it('saves then gets a doc (upsert overwrites)', async () => {
    const { repo, objectId } = await setup();
    await repo.save(objectId, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] });
    expect((await repo.get(objectId))?.content?.[0].content?.[0].text).toBe('one');
    await repo.save(objectId, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'two' }] }] });
    expect((await repo.get(objectId))?.content?.[0].content?.[0].text).toBe('two');
  });

  it('all() lists saved docs', async () => {
    const { repo, objectId } = await setup();
    await repo.save(objectId, { type: 'doc', content: [{ type: 'paragraph' }] });
    const all = await repo.all();
    expect(all.map((r) => r.objectId)).toContain(objectId);
  });

  it('getMany reads the docs of the given objects only, in one go', async () => {
    const { repo, objectId } = await setup();
    await repo.save(objectId, { type: 'doc', content: [{ type: 'paragraph' }] });
    expect((await repo.getMany([objectId, 'missing'])).map((r) => r.objectId)).toEqual([objectId]);
    expect(await repo.getMany([])).toEqual([]);
  });

  it('updatedAtAll maps object ids to their doc edit time', async () => {
    const { repo, objectId } = await setup();
    await repo.save(objectId, { type: 'doc', content: [] });
    const map = await repo.updatedAtAll();
    expect(Object.keys(map)).toEqual([objectId]);
    expect(Number.isNaN(Date.parse(map[objectId]))).toBe(false);
  });

  it('saving an identical doc keeps its edit time; a changed doc moves it', async () => {
    const { repo, objectId } = await setup();
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'same' }] }] };
    await repo.save(objectId, doc);
    const first = (await repo.updatedAtAll())[objectId];
    await new Promise((r) => setTimeout(r, 5));
    await repo.save(objectId, structuredClone(doc));
    expect((await repo.updatedAtAll())[objectId]).toBe(first);
    await new Promise((r) => setTimeout(r, 5));
    await repo.save(objectId, { type: 'doc', content: [] });
    expect((await repo.updatedAtAll())[objectId]).not.toBe(first);
  });
});

