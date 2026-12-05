import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos, type Repos } from '../db/index';
import { richDocExtensions } from '../editor/extensions';
import type { ProseMirrorJSON } from '../../types/domain';
import { planImport, type ImportSource, type ImportWorkspace } from './plan';
import { memorySource } from './memorySource';
import { runImport } from './importRun';

const schema = getSchema(richDocExtensions(''));
const PNG = 'iVBORw0KGgo=';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  return { repos, workspace: () => workspaceOf(repos) };
}

async function workspaceOf(repos: Repos): Promise<ImportWorkspace> {
  const types = await repos.objectTypes.findAll();
  return {
    objects: await repos.objects.findAll(),
    types,
    pageTypeId: types.find((t) => t.name === 'Page')!.id,
    dailyNoteTypeId: types.find((t) => t.name === 'Daily Note')!.id,
  };
}

async function importFolder(repos: Repos, source: ImportSource, mode: 'skip' | 'copy' = 'skip') {
  const plan = await planImport(source, await workspaceOf(repos));
  const summary = await runImport(repos, plan, source, mode);
  return { plan, summary };
}

const byTitle = async (repos: Repos, title: string) => (await repos.objects.findAll()).find((o) => o.title === title)!;
const textOf = (doc: ProseMirrorJSON | null): string => JSON.stringify(doc);

const VAULT = {
  'Projects/Atlas.md': [
    '---',
    'type: Project',
    'Status: Doing',
    'Due: 2026-12-09',
    'Points: 3',
    'Owner: "[[Ada Lovelace]]"',
    'tags: [work, "deep-focus"]',
    'cssclasses: wide',
    '---',
    '# Atlas',
    '',
    'Owned by [[Ada Lovelace|Ada]], see [the plan](../Plan%20B.md) and [[Nowhere]]. #launch',
    '',
    '![[shot.png]]',
    '',
    '- [ ] Draft 📅 2026-12-10',
    '- [/] Review',
  ].join('\n'),
  'Projects/Hermes.md': '---\ntype: Project\nStatus: Done\n---\nSee [[Atlas]].',
  'Projects/Zeus.md': '---\ntype: Project\nStatus: Doing\n---\n',
  'Projects/Apollo.md': '---\ntype: Project\nStatus: Done\n---\n',
  'Reading/Dune.md': '---\nauthor: Frank Herbert\nrating: 5\n---\nA classic.',
  'Daily/2026-12-05.md': '---\nmood: 7\n---\nCalm day.',
  'People/Ada Lovelace.md': '---\naliases: [Ada]\n---\nMathematician.',
  'Plan B.md': 'The plan, by [[Ada]].',
  'Daily/2026-12-04.md': 'Met [[Atlas]] team.\n- [x] Ship',
  'assets/shot.png': { base64: PNG },
  'assets/report.pdf': { base64: PNG },
  '.obsidian/app.json': '{}',
};

describe('planImport', () => {
  it('previews notes, types, properties, files and warnings without writing', async () => {
    const { repos } = await setup();
    const before = (await repos.objects.findAll()).length;
    const plan = await planImport(memorySource(VAULT), await workspaceOf(repos));
    expect(plan.notes.map((n) => n.title).sort()).toEqual(['2026-12-04', '2026-12-05', 'Ada Lovelace', 'Apollo', 'Atlas', 'Dune', 'Hermes', 'Plan B', 'Zeus']);
    expect(plan.notes.find((n) => n.title === '2026-12-04')!.daily).toBe(true);
    expect([...plan.files.keys()]).toEqual(['assets/shot.png']);
    expect(plan.warnings).toEqual([
      { kind: 'missingLink', path: 'Projects/Atlas.md', detail: 'Nowhere' },
      { kind: 'propertyList', path: 'Daily/2026-12-05.md' },
    ]);
    const project = [...plan.types.values()].find((t) => t.name === 'Project')!;
    expect(project.existingId).toBeNull();
    expect(project.properties.map((d) => [d.name, d.kind])).toEqual([
      ['Status', 'label'], ['Due', 'date'], ['Points', 'number'], ['Owner', 'object'],
    ]);
    // A Page holds no properties: a note without a type that has some becomes a Note.
    expect([...plan.types.values()].find((t) => t.name === 'Note')!.properties.map((d) => [d.name, d.kind])).toEqual([['author', 'text'], ['rating', 'number']]);
    expect((await repos.objects.findAll()).length).toBe(before);
  });

  it('reads the notes in batches and stops when cancelled', async () => {
    const { repos } = await setup();
    const controller = new AbortController();
    controller.abort();
    await expect(planImport(memorySource(VAULT), await workspaceOf(repos), { signal: controller.signal })).rejects.toThrow('cancelled');
  });
});

describe('runImport', () => {
  it('makes the objects, with type, properties, tags, links, files, to-dos and the day', async () => {
    const { repos } = await setup();
    const source = memorySource(VAULT);
    const { summary } = await importFolder(repos, source);
    expect(summary).toEqual({ notes: 9, addedToDays: 0, skipped: 0, files: 1, cancelled: false, warnings: [] });

    const atlas = await byTitle(repos, 'Atlas');
    const ada = await byTitle(repos, 'Ada Lovelace');
    const plan = await byTitle(repos, 'Plan B');
    const project = (await repos.objectTypes.findAll()).find((t) => t.name === 'Project')!;
    const prop = (name: string) => project.properties.find((d) => d.name === name)!;
    expect(atlas.typeId).toBe(project.id);
    expect(atlas.properties).toEqual({
      [prop('Status').id]: 'Doing', [prop('Due').id]: '2026-12-09', [prop('Points').id]: 3, [prop('Owner').id]: [ada.id],
    });
    expect(ada.typeId).toBe((await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id);
    // A day holds no properties: they open its text.
    expect(textOf(await repos.objectDocs.get('daily-2026-12-05'))).toContain('"text":"mood: 7"');
    expect(prop('Status').choices).toEqual(['Doing', 'Done']);
    expect((await repos.tags.tagsForObject(atlas.id)).map((t) => t.name).sort()).toEqual(['deep-focus', 'launch', 'work']);

    const doc = (await repos.objectDocs.get(atlas.id))!;
    schema.nodeFromJSON(doc).check();
    // Link text other than the title stays as the link's own text, so a rename keeps it.
    expect(textOf(doc)).toContain(`"targetId":"${ada.id}","label":"Ada Lovelace","alias":"Ada"`);
    expect(textOf(doc)).toContain(`"targetId":"${plan.id}","label":"Plan B","alias":"the plan"`);
    expect(textOf(doc)).toContain('[[Nowhere]]');
    expect(textOf(doc)).toContain('"state":"doing"');
    // `# Atlas` repeated the title: it is shown once.
    expect(doc.content![0].type).not.toBe('heading');
    expect(textOf(doc)).toContain('"date":"2026-12-10"');
    const image = doc.content!.find((n) => n.type === 'image')!;
    expect((await repos.attachments.get(image.attrs!.attachmentId as string))).toMatchObject({ name: 'shot.png', mime: 'image/png', data: PNG });

    expect((await repos.links.findBacklinks(ada.id)).map((b) => b.sourceObjectTitle).sort()).toEqual(['Atlas', 'Plan B']);
    expect((await repos.relations.findIncoming(ada.id)).map((r) => r.sourceObjectTitle)).toEqual(['Atlas']);
    const day = (await repos.objects.findAll()).find((o) => o.title === '2026-12-04')!;
    expect(day.id).toBe('daily-2026-12-04');
    expect(textOf(await repos.objectDocs.get(day.id))).toMatch(/"taskItem","attrs":\{"checked":true,"state":"done","id":"[0-9a-f-]{36}"\}/);
    expect(await repos.search.search('Mathematician')).toHaveLength(1);
    // The folder is only read.
    expect(source.reads.every((p) => !p.startsWith('.obsidian'))).toBe(true);
  });

  it('a second import of the same folder brings nothing twice, unless asked for copies', async () => {
    const { repos } = await setup();
    await importFolder(repos, memorySource(VAULT));
    const count = (await repos.objects.findAll()).length;
    const again = await importFolder(repos, memorySource(VAULT));
    expect(again.plan.notes.every((n) => n.duplicateOf)).toBe(true);
    expect(again.summary).toMatchObject({ notes: 0, skipped: 9 });
    expect((await repos.objects.findAll()).length).toBe(count);
    expect((await repos.objectTypes.findAll()).filter((t) => t.name === 'Project')).toHaveLength(1);

    const copies = await importFolder(repos, memorySource(VAULT), 'copy');
    expect(copies.summary).toMatchObject({ notes: 7, addedToDays: 2, skipped: 0 });
    expect((await repos.objects.findAll()).filter((o) => o.title === 'Atlas')).toHaveLength(2);
    const day = await repos.objectDocs.get('daily-2026-12-04');
    expect(textOf(day).match(/Ship/g)).toHaveLength(2);
    // The day as it was before the copy went in stays in its version history.
    const [before] = await repos.versions.list('daily-2026-12-04');
    expect(before.reason).toBe('import');
    expect((await repos.versions.text(before.id))!.match(/Ship/g)).toHaveLength(1);
  });

  it('cancelling keeps what was imported; its links to notes never written become text', async () => {
    const { repos } = await setup();
    const source = memorySource({ 'A.md': 'To [[B]]', 'B.md': 'To [[A]]' });
    const plan = await planImport(source, await workspaceOf(repos));
    const controller = new AbortController();
    const summary = await runImport(repos, plan, source, 'skip', { signal: controller.signal, onProgress: ({ done }) => { if (done === 1) controller.abort(); } });
    expect(summary).toMatchObject({ notes: 1, cancelled: true });
    const a = await byTitle(repos, 'A');
    const doc = await repos.objectDocs.get(a.id);
    expect(textOf(doc)).not.toContain('wikilink');
    expect(textOf(doc)).toContain('"text":"B"');
    expect(await repos.links.allEdges()).toEqual([]);
  });

  it('two files for one day make one daily note with both texts', async () => {
    const { repos } = await setup();
    const files = { 'a/2026-12-04.md': 'Morning.', 'b/2026-12-04.md': 'Evening.', 'Links.md': '[[2026-12-04]]' };
    const { summary } = await importFolder(repos, memorySource(files));
    expect(summary).toMatchObject({ notes: 2, addedToDays: 1 });
    const days = (await repos.objects.findAll()).filter((o) => o.title === '2026-12-04');
    expect(days.map((d) => d.id)).toEqual(['daily-2026-12-04']);
    expect(textOf(await repos.objectDocs.get('daily-2026-12-04'))).toMatch(/Morning.*Evening/);
    expect((await importFolder(repos, memorySource(files))).summary).toMatchObject({ notes: 0, addedToDays: 0, skipped: 3 });
  });

  it('an exported note whose object is in the Trash comes in under a new id, so Restore still works', async () => {
    const { repos } = await setup();
    const pageId = (await workspaceOf(repos)).pageTypeId;
    const gone = await repos.objects.create({ typeId: pageId, title: 'Gone' });
    await repos.trash.moveToTrash(gone.id);
    await importFolder(repos, memorySource({ 'Gone.md': `---\nannoto-id: ${gone.id}\n---\nBack.` }));
    const back = await byTitle(repos, 'Gone');
    expect(back.id).not.toBe(gone.id);
    expect(await repos.trash.restore(gone.id, pageId)).toBe('restored');
  });

  it('a file gone since the preview is left out and said', async () => {
    const { repos } = await setup();
    const source = memorySource({ 'A.md': '![](pic.png)', 'pic.png': { base64: PNG } });
    const plan = await planImport(source, await workspaceOf(repos));
    const summary = await runImport(repos, plan, { readFile: async () => null }, 'skip');
    expect(summary.warnings).toEqual([{ kind: 'missingFile', path: 'A.md', detail: 'pic.png' }]);
    expect(textOf(await repos.objectDocs.get((await byTitle(repos, 'A')).id))).not.toContain('image');
  });
});
