import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos, type Repos } from '../db/index';
import { richDocExtensions } from '../editor/extensions';
import { exportWorkspace, type ExportSource } from '../export/exportRun';
import type { ProseMirrorJSON } from '../../types/domain';
import { planImport, type ImportSource } from './plan';
import { runImport } from './importRun';

const schema = getSchema(richDocExtensions(''));
const PNG = 'iVBORw0KGgoAAAANSUhEUg==';

async function workspace() {
  const db = createTestClient();
  await runMigrations(db);
  return createRepos(db);
}

const t = (text: string, ...marks: (string | { type: string; attrs: Record<string, unknown> })[]): ProseMirrorJSON =>
  ({ type: 'text', text, ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}) });
const p = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'paragraph', content });
const item = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'listItem', content });
const cell = (type: string, ...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type, content: [p(...content)] });
const todo = (state: string, ...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'taskItem', attrs: { checked: state === 'done', state }, content: [p(...content)] });

/** Everything the export writes and the import reads, in one body. */
function richDoc(adaId: string, imageId: string): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [t('Plan')] },
      p(t('Plain, '), t('bold', 'bold'), t(' and '), t('both', 'bold', 'italic'), t(', '), t('code `x`', 'code'), t(', '), t('gone', 'strike'), t(', '),
        t('marked', 'highlight'), t(', '), t('under', 'underline'), t(', '), t('a link', { type: 'link', attrs: { href: 'https://annoto.app/docs' } }),
        t(' and '), { type: 'wikilink', attrs: { targetId: adaId, label: 'Ada Lovelace' } }, t('.')),
      p(t('Stars * and _under_scores_, #notatag, 1. not a list, [brackets], a\\b, ==not== and $5')),
      p(t('line one'), { type: 'hardBreak' }, t('line two')),
      { type: 'bulletList', content: [item(p(t('one')), { type: 'bulletList', content: [item(p(t('one a')))] }), item(p(t('two')))] },
      { type: 'orderedList', attrs: { start: 3 }, content: [item(p(t('third'))), item(p(t('fourth')))] },
      { type: 'taskList', content: [
        todo('open', t('Draft '), { type: 'dueDate', attrs: { date: '2026-12-10', label: '' } }),
        todo('doing', t('Review')),
        todo('open', t('Water '), { type: 'dueDate', attrs: { date: '2026-12-10', label: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', repeat: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', time: null, duration: null } }),
        todo('open', t('Call '), { type: 'dueDate', attrs: { date: '2026-12-10', label: 'BYHOUR=9;BYMINUTE=30', repeat: null, time: '09:30', duration: null } }),
        todo('done', t('Pick')),
      ] },
      { type: 'blockquote', content: [p(t('Quoted'))] },
      { type: 'toggle', content: [p(t('Why '), t('now', 'bold')), p(t('Rent went up.')), { type: 'toggle', content: [p(t('Inner')), p(t('deep'))] }] },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const fence = "```";\n\nlet b = 1;')] },
      { type: 'horizontalRule' },
      { type: 'table', content: [
        { type: 'tableRow', content: [cell('tableHeader', t('Name')), cell('tableHeader', t('Role'))] },
        { type: 'tableRow', content: [cell('tableCell', t('Ada')), cell('tableCell', t('Lead', 'bold'), t(' | design'))] },
        { type: 'tableRow', content: [cell('tableCell', t('Sam')), cell('tableCell', t('one'), { type: 'hardBreak' }, t('two'))] },
      ] },
      { type: 'image', attrs: { attachmentId: imageId, alt: 'Shot', title: '', caption: '' } },
    ],
  };
}

/** A doc as a reader sees it: links by title, files by content, no ids the import makes anew, marks in one order. */
async function seen(repos: Repos, doc: ProseMirrorJSON | null): Promise<unknown> {
  const titles = new Map((await repos.objects.findAll()).map((o) => [o.id, o.title]));
  const files = new Map<string, string>();
  const walk = async (n: ProseMirrorJSON): Promise<unknown> => {
    const attrs = { ...(n.attrs ?? {}) };
    if (n.type === 'taskItem') delete attrs.id;
    if (n.type === 'wikilink') attrs.targetId = titles.get(attrs.targetId as string);
    if (n.type === 'image') {
      const id = attrs.attachmentId as string;
      if (!files.has(id)) files.set(id, (await repos.attachments.get(id))?.data ?? 'missing');
      return { type: 'image', file: files.get(id), alt: attrs.alt };
    }
    return {
      type: n.type,
      ...(n.text !== undefined ? { text: n.text } : {}),
      ...(Object.keys(attrs).length ? { attrs } : {}),
      ...(n.marks ? { marks: [...n.marks].sort((a, b) => a.type.localeCompare(b.type)) } : {}),
      ...(n.content ? { content: await Promise.all(n.content.map(walk)) } : {}),
    };
  };
  return doc ? walk(doc) : null;
}

/** The export as files in memory, read back as an import source. */
async function exportToMemory(repos: Repos): Promise<ImportSource> {
  const files = new Map<string, { text: string } | { base64: string }>();
  const objects = await repos.objects.findAll();
  const members = await repos.tags.allMemberships();
  const source: ExportSource = {
    objects,
    types: await repos.objectTypes.findAll(),
    tagsOf: (id) => members.get(id) ?? [],
    collectionName: () => null,
    getDoc: async (id) => (await repos.objectDocs.get(id)) ?? { type: 'doc' },
    loadAttachment: (id) => repos.attachments.get(id),
  };
  await exportWorkspace(source, { write: async (path, content) => { files.set(path, content); } });
  return {
    label: 'Annoto export',
    single: false,
    files: [...files].map(([path, c]) => ({ path, size: 'text' in c ? c.text.length : c.base64.length })),
    readTexts: async (paths) => paths.map((path) => { const c = files.get(path); return c && 'text' in c ? c.text : null; }),
    readFile: async (path) => { const c = files.get(path); return c && 'base64' in c ? c.base64 : null; },
  };
}

async function importInto(repos: Repos, source: ImportSource) {
  const types = await repos.objectTypes.findAll();
  const plan = await planImport(source, {
    objects: await repos.objects.findAll(), types,
    pageTypeId: types.find((x) => x.name === 'Page')!.id, dailyNoteTypeId: types.find((x) => x.name === 'Daily Note')!.id,
  });
  return { plan, summary: await runImport(repos, plan, source, 'skip') };
}

/** Each object as a reader sees it: type, title, tags, properties by name (links by title), body. */
async function snapshot(repos: Repos) {
  const types = new Map((await repos.objectTypes.findAll()).map((x) => [x.id, x]));
  const titles = new Map((await repos.objects.findAll()).map((o) => [o.id, o.title]));
  const out: Record<string, unknown> = {};
  for (const o of await repos.objects.findAll()) {
    const type = types.get(o.typeId)!;
    const properties = Object.fromEntries(type.properties.flatMap((d) => {
      const v = o.properties?.[d.id];
      if (v === undefined) return [];
      return [[d.name, d.kind === 'object' ? (v as string[]).map((id) => titles.get(id)) : v]];
    }));
    out[`${type.name}/${o.title}`] = {
      created: o.createdAt,
      tags: (await repos.tags.tagsForObject(o.id)).map((x) => x.name).sort(),
      properties,
      doc: await seen(repos, await repos.objectDocs.get(o.id)),
    };
  }
  return out;
}

describe('Markdown round trip', () => {
  it('export, then import into an empty workspace, gives the same notes', async () => {
    const from = await workspace();
    const project = await from.objectTypes.create({
      name: 'Project',
      properties: [
        { id: 'status', name: 'Status', kind: 'text' }, { id: 'due', name: 'Due', kind: 'date' }, { id: 'points', name: 'Points', kind: 'number' },
        { id: 'done', name: 'Done', kind: 'checkbox' }, { id: 'owner', name: 'Owner', kind: 'object' },
      ],
    });
    const pageId = (await from.objectTypes.findAll()).find((x) => x.name === 'Page')!.id;
    const ada = await from.objects.create({ typeId: pageId, title: 'Ada Lovelace' });
    await from.objectDocs.save(ada.id, { type: 'doc', content: [p(t('Mathematician.'))] });
    const atlas = await from.objects.create({ typeId: project.id, title: 'Q3 / Q4: Atlas' });
    await from.objects.update(atlas.id, { properties: { status: 'Doing', due: '2026-12-09', points: 3, done: 'doing', owner: [ada.id] } });
    const imageId = await from.attachments.create({ name: 'shot.png', mime: 'image/png', size: 16, data: PNG });
    await from.objectDocs.save(atlas.id, richDoc(ada.id, imageId));
    for (const tag of ['work', 'deep/focus']) await from.tags.addTag(atlas.id, (await from.tags.findOrCreate(tag)).id);
    const day = await from.objects.create({ id: 'daily-2026-12-04', typeId: (await from.objectTypes.findAll()).find((x) => x.name === 'Daily Note')!.id, title: '2026-12-04' });
    await from.objectDocs.save(day.id, { type: 'doc', content: [p(t('Met '), { type: 'wikilink', attrs: { targetId: atlas.id, label: 'Q3 / Q4: Atlas' } })] });

    const source = await exportToMemory(from);
    const to = await workspace();
    const { plan, summary } = await importInto(to, source);
    expect(plan.warnings).toEqual([]);
    expect(summary).toMatchObject({ notes: 3, files: 1, skipped: 0 });
    for (const o of await to.objects.findAll()) {
      const doc = await to.objectDocs.get(o.id);
      if (doc) schema.nodeFromJSON(doc).check();
    }
    expect(await snapshot(to)).toEqual(await snapshot(from));
    // Exported ids come back: links made later to these notes still find them.
    expect((await to.objects.findAll()).map((o) => o.id).sort()).toEqual([ada.id, atlas.id, day.id].sort());
  });

  it('importing an export into the workspace it came from brings nothing twice', async () => {
    const repos = await workspace();
    const pageId = (await repos.objectTypes.findAll()).find((x) => x.name === 'Page')!.id;
    const note = await repos.objects.create({ typeId: pageId, title: 'Note' });
    await repos.objects.update(note.id, { title: 'Renamed since' });
    const source = await exportToMemory(repos);
    await repos.objects.update(note.id, { title: 'Renamed again' });
    const { summary } = await importInto(repos, source);
    expect(summary).toMatchObject({ notes: 0, skipped: 1 });
  });
});
