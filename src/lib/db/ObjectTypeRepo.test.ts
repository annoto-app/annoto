import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  return createObjectTypeRepo(db);
}

async function setupWithDb() {
  const db = createTestClient();
  await runMigrations(db);
  return { db };
}

describe('ObjectTypeRepo', () => {
  it('a type saved without an icon wears one guessed from its name', async () => {
    const repo = await setup();
    const person = await repo.create({ name: 'Person' });
    const odd = await repo.create({ name: 'Zorblax' });
    expect((await repo.findById(person.id))!.icon).toBe('user');
    expect((await repo.findById(odd.id))!.icon).toBeNull();
  });

  it('seeds the Daily Note default template once; a cleared template stays cleared', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repo = createObjectTypeRepo(db);
    const daily = (await repo.findAll()).find((t) => t.name === 'Daily Note')!;
    expect(daily.templates?.templates.map((t) => t.name)).toEqual(['Workday', 'Weekly review']);
    await repo.setTemplates(daily.id, null); // built-ins accept template edits
    await runMigrations(db); // next boot must not re-seed
    expect((await repo.findById(daily.id))!.templates).toBeNull();
  });

  it('gives saved Daily Note section headings their icon', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const noIcon = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Focus' }] }] };
    await db.execute(`UPDATE object_types SET template = ? WHERE name = 'Daily Note'`, [JSON.stringify({ defaultId: 'a', templates: [{ id: 'a', name: 'A', doc: noIcon }] })]);
    await runMigrations(db);
    const daily = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Daily Note')!;
    const [head, cap] = daily.templates!.templates[0].doc.content!;
    expect(head.attrs?.icon).toBe('target');
    expect(cap.attrs?.variant).toBe('caption');
    await runMigrations(db); // idempotent: no second caption
    const again = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Daily Note')!;
    expect(again.templates!.templates[0].doc.content).toHaveLength(2);
  });

  it('upgrades the single-template format, keeping the edited Workday doc', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const edited = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mine' }] }] };
    await db.execute(`UPDATE object_types SET template = ? WHERE name = 'Daily Note'`, [JSON.stringify(edited)]);
    await runMigrations(db);
    const daily = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Daily Note')!;
    expect(daily.templates?.templates[0].doc).toEqual(edited);
    expect(daily.templates?.templates[1].name).toBe('Weekly review');
  });

  it('findAll returns the seeded builtins with mapped fields', async () => {
    const repo = await setup();
    const types = await repo.findAll();
    expect(types).toHaveLength(2);
    const page = types.find((t) => t.name === 'Page')!;
    expect(page.isBuiltin).toBe(true);
    expect(page.icon).toBe('file-text');
    expect(types.some((t) => t.name === 'Daily Note' && t.isBuiltin)).toBe(true);
  });

  it('findById returns null for an unknown id', async () => {
    const repo = await setup();
    expect(await repo.findById('nope')).toBeNull();
  });

  it('findById returns the type for a known id', async () => {
    const repo = await setup();
    const all = await repo.findAll();
    const found = await repo.findById(all[0].id);
    expect(found?.id).toBe(all[0].id);
  });

  it('findAll parses properties defaulting to []', async () => {
    const repo = await setup();
    const page = (await repo.findAll()).find((t) => t.name === 'Page')!;
    expect(page.properties).toEqual([]);
  });

  it('creates a custom type with properties', async () => {
    const repo = await setup();
    const t = await repo.create({
      name: 'Book', icon: '📕', color: null,
      properties: [{ id: 'p1', name: 'Author', kind: 'text' }],
    });
    expect(t.isBuiltin).toBe(false);
    expect(t.name).toBe('Book');
    expect(t.properties).toEqual([{ id: 'p1', name: 'Author', kind: 'text' }]);
    const reloaded = await repo.findById(t.id);
    expect(reloaded?.properties).toEqual([{ id: 'p1', name: 'Author', kind: 'text' }]);
  });

  it('updates name/icon/color/properties', async () => {
    const repo = await setup();
    const t = await repo.create({ name: 'Book' });
    const updated = await repo.update(t.id, {
      name: 'Novel', icon: '📗',
      properties: [{ id: 'p2', name: 'Genre', kind: 'label', choices: ['Sci-Fi'] }],
    });
    expect(updated.name).toBe('Novel');
    expect(updated.icon).toBe('📗');
    expect(updated.properties[0].choices).toEqual(['Sci-Fi']);
  });

  it('refuses to update the builtin Page type', async () => {
    const repo = await setup();
    const page = (await repo.findAll()).find((t) => t.name === 'Page')!;
    await expect(repo.update(page.id, { name: 'Hacked' })).rejects.toThrow();
  });

  it('deletes an unused custom type', async () => {
    const repo = await setup();
    const t = await repo.create({ name: 'Temp' });
    await repo.delete(t.id);
    expect(await repo.findById(t.id)).toBeNull();
  });

  it('refuses to delete the builtin type', async () => {
    const repo = await setup();
    const page = (await repo.findAll()).find((t) => t.name === 'Page')!;
    await expect(repo.delete(page.id)).rejects.toThrow();
  });

  it('refuses to delete a type that has objects', async () => {
    const { db } = await setupWithDb();
    const repo = createObjectTypeRepo(db);
    const objects = createObjectRepo(db);
    const t = await repo.create({ name: 'Used' });
    await objects.create({ typeId: t.id });
    expect(await repo.countObjects(t.id)).toBe(1);
    await expect(repo.delete(t.id)).rejects.toThrow();
  });
});
