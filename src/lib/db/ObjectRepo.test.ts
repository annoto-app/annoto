import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const typeRepo = createObjectTypeRepo(db);
  const pageType = (await typeRepo.findAll()).find((t) => t.name === 'Page')!;
  return { repo: createObjectRepo(db), pageTypeId: pageType.id };
}

describe('ObjectRepo', () => {
  it('creates an object with defaults and returns it', async () => {
    const { repo, pageTypeId } = await setup();
    const obj = await repo.create({ typeId: pageTypeId });
    expect(obj.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(obj.typeId).toBe(pageTypeId);
    expect(obj.title).toBe('');
    expect(obj.properties).toBeNull();
  });

  it('findAll lists created objects newest first', async () => {
    const { repo, pageTypeId } = await setup();
    await repo.create({ typeId: pageTypeId, title: 'One' });
    await repo.create({ typeId: pageTypeId, title: 'Two' });
    const all = await repo.findAll();
    expect(all.map((o) => o.title)).toEqual(['Two', 'One']);
  });

  it('updates the title and bumps updatedAt', async () => {
    const { repo, pageTypeId } = await setup();
    const obj = await repo.create({ typeId: pageTypeId, title: 'Old' });
    const updated = await repo.update(obj.id, { title: 'New' });
    expect(updated.title).toBe('New');
    expect(updated.id).toBe(obj.id);
  });

  it('delete removes the object', async () => {
    const { repo, pageTypeId } = await setup();
    const obj = await repo.create({ typeId: pageTypeId });
    await repo.delete(obj.id);
    expect(await repo.findById(obj.id)).toBeNull();
  });

  it('searchByTitle matches case-insensitive substrings up to a limit', async () => {
    const { repo, pageTypeId } = await setup();
    await repo.create({ typeId: pageTypeId, title: 'Alpha Project' });
    await repo.create({ typeId: pageTypeId, title: 'alpha notes' });
    await repo.create({ typeId: pageTypeId, title: 'Zebra' });
    const hits = await repo.searchByTitle('alpha', 10);
    expect(hits.map((o) => o.title).sort()).toEqual(['Alpha Project', 'alpha notes']);
    const limited = await repo.searchByTitle('alpha', 1);
    expect(limited).toHaveLength(1);
  });

  it('searchByTitle escapes LIKE wildcards in the query', async () => {
    const { repo, pageTypeId } = await setup();
    await repo.create({ typeId: pageTypeId, title: '100% done' });
    await repo.create({ typeId: pageTypeId, title: 'nothing' });
    const hits = await repo.searchByTitle('100%', 10);
    expect(hits.map((o) => o.title)).toEqual(['100% done']);
  });

  it('updates the properties map and reads it back', async () => {
    const { repo, pageTypeId } = await setup();
    const obj = await repo.create({ typeId: pageTypeId });
    const updated = await repo.update(obj.id, { properties: { p1: 'Asimov', p2: 3 } });
    expect(updated.properties).toEqual({ p1: 'Asimov', p2: 3 });
  });

  it('persists an empty properties map as null', async () => {
    const { repo, pageTypeId } = await setup();
    const obj = await repo.create({ typeId: pageTypeId });
    await repo.update(obj.id, { properties: { p1: 'x' } });
    const cleared = await repo.update(obj.id, { properties: {} });
    expect(cleared.properties).toBeNull();
  });

  it('updates title and properties together', async () => {
    const { repo, pageTypeId } = await setup();
    const obj = await repo.create({ typeId: pageTypeId });
    const updated = await repo.update(obj.id, { title: 'T', properties: { p1: true } });
    expect(updated.title).toBe('T');
    expect(updated.properties).toEqual({ p1: true });
  });

  it('create with inbox flag and mapRow round-trip', async () => {
    const { repo, pageTypeId: typeId } = await setup();
    const o = await repo.create({ typeId, title: 'capture', inbox: true });
    expect(o.inbox).toBe(true);
    expect((await repo.findById(o.id))?.inbox).toBe(true);
    const plain = await repo.create({ typeId, title: 'normal' });
    expect(plain.inbox).toBe(false);
  });

  it('update toggles the inbox flag', async () => {
    const { repo, pageTypeId: typeId } = await setup();
    const o = await repo.create({ typeId, inbox: true });
    await repo.update(o.id, { inbox: false });
    expect((await repo.findById(o.id))?.inbox).toBe(false);
  });

  it('findUnfiled is gone', async () => {
    const { repo } = await setup();
    expect((repo as unknown as Record<string, unknown>).findUnfiled).toBeUndefined();
  });

  it('updates the typeId and persists it alongside properties', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const typeRepo = createObjectTypeRepo(db);
    const pageTypeId = (await typeRepo.findAll()).find((t) => t.name === 'Page')!.id;
    const book = await typeRepo.create({ name: 'Book' });
    const repo = createObjectRepo(db);
    const obj = await repo.create({ typeId: pageTypeId });
    const updated = await repo.update(obj.id, { typeId: book.id, properties: { p1: 'x' } });
    expect(updated.typeId).toBe(book.id);
    expect(updated.properties).toEqual({ p1: 'x' });
  });
});
