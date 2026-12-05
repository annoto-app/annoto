import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { todayIso } from '../lib/date/day';
import type { ProseMirrorJSON, TemplateSet } from '../types/domain';

async function freshStore() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  return { store, repos };
}

const textDoc = (...lines: string[]): ProseMirrorJSON => ({
  type: 'doc',
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

/** A Meeting type with a Status label and two templates; Standup is the default and tags new notes "work". */
async function meetingSetup() {
  const env = await freshStore();
  const { store } = env;
  const typeId = await store.getState().createType({ name: 'Meeting' });
  await store.getState().updateType(typeId, { properties: [{ id: 'p-status', name: 'Status', kind: 'label', choices: ['Open', 'Done'] }] });
  await store.getState().addTag(await store.getState().createObject(store.getState().pageTypeId), 'work');
  const workTag = store.getState().tags.find((t) => t.name === 'work')!;
  const set: TemplateSet = {
    defaultId: 'standup',
    templates: [
      { id: 'standup', name: 'Standup', title: '{{date}} – {{title}}', doc: textDoc('Notes on {{title}}, {{date}}'), properties: { 'p-status': 'Open', gone: 'x' }, tagIds: [workTag.id, 'deleted-tag'] },
      { id: 'retro', name: 'Retro', doc: textDoc('What went well?') },
    ],
  };
  await store.getState().setTypeTemplates(typeId, set);
  return { ...env, typeId, workTag };
}

describe('creating from a template', () => {
  it('applies the default template: title pattern, body variables, properties and tags', async () => {
    const { store, repos, typeId, workTag } = await meetingSetup();
    const id = await store.getState().createObject(typeId, 'Sync');
    const obj = store.getState().objects.find((o) => o.id === id)!;
    expect(obj.title).toBe(`${todayIso()} – Sync`);
    expect(obj.properties).toEqual({ 'p-status': 'Open' }); // a value for a deleted property is dropped
    expect(JSON.stringify(await repos.objectDocs.get(id))).toContain(`Notes on ${todayIso()} – Sync, ${todayIso()}`);
    expect((await repos.tags.tagsForObject(id)).map((t) => t.id)).toEqual([workTag.id]); // a deleted tag is skipped
  });

  it('uses the chosen template', async () => {
    const { store, repos, typeId } = await meetingSetup();
    const id = await store.getState().createObject(typeId, 'Q3', 'retro');
    expect(store.getState().objects.find((o) => o.id === id)!.title).toBe('Q3');
    expect(JSON.stringify(await repos.objectDocs.get(id))).toContain('What went well?');
  });

  it('starts blank when asked, and stays blank on first open', async () => {
    const { store, repos, typeId } = await meetingSetup();
    const id = await store.getState().createObject(typeId, 'Plain', null);
    expect(store.getState().objects.find((o) => o.id === id)!.properties).toBeNull();
    expect(JSON.stringify(await store.getState().getDoc(id))).not.toContain('Notes on');
    expect(await repos.tags.tagsForObject(id)).toEqual([]);
  });

  it('fills variables when a doc first opens from the default template (objects made elsewhere)', async () => {
    const { store, typeId } = await meetingSetup();
    const id = await store.getState().createObjectTitled('From MCP', typeId);
    expect(JSON.stringify(await store.getState().getDoc(id))).toContain(`Notes on From MCP, ${todayIso()}`);
  });
});

describe('saveAsTemplate', () => {
  it("adds the object's body, properties and tags as a template of its type", async () => {
    const { store, typeId, workTag } = await meetingSetup();
    const id = await store.getState().createObject(typeId, 'Board review', 'retro');
    await store.getState().setPropertyValue(id, 'p-status', 'Done');
    await store.getState().addTag(id, 'work');
    const templateId = await store.getState().saveAsTemplate(id);
    const set = store.getState().objectTypes.find((t) => t.id === typeId)!.templates!;
    const saved = set.templates.find((t) => t.id === templateId)!;
    expect(saved).toMatchObject({ name: 'Board review', properties: { 'p-status': 'Done' }, tagIds: [workTag.id] });
    expect(JSON.stringify(saved.doc)).toContain('What went well?');
    expect(set.defaultId).toBe('standup'); // an existing default stays
  });

  it("makes a type's first template its default", async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId, 'Reading list');
    await store.getState().saveDoc(id, textDoc('Books to read'));
    const templateId = await store.getState().saveAsTemplate(id);
    const page = store.getState().objectTypes.find((t) => t.id === store.getState().pageTypeId)!;
    expect(page.templates?.defaultId).toBe(templateId);
  });
});
