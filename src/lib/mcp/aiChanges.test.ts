// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { makeMcpDeps } from './testDeps';
import { addDays, todayIso } from '../date/day';
import { docPlainText } from '../editor/doc';
import { docSchema } from '../editor/unknownContent';
import { APPEND_BLOCKS_EVENT, type AppendBlocks } from '../editor/appendBlocks';
import type { ProseMirrorJSON } from '../../types/domain';

const para = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const docOf = (...lines: string[]): ProseMirrorJSON => ({ type: 'doc', content: lines.map(para) });
/** A doc as an open editor saves it: every attribute the schema defines, which an AI's blocks leave out. */
const asEditorSaves = (doc: ProseMirrorJSON): ProseMirrorJSON => docSchema().nodeFromJSON(doc).toJSON() as ProseMirrorJSON;

async function setup() {
  const mcp = await makeMcpDeps();
  await mcp.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'Test client' } });
  const ws = () => mcp.workspace.getState();
  const page = async (title: string, ...lines: string[]) => {
    const id = await ws().createObjectTitled(title);
    await ws().saveDoc(id, docOf(...lines));
    return id;
  };
  const text = async (id: string) => docPlainText(await ws().getDoc(id));
  return { ...mcp, ws, page, text };
}

describe('what an AI client changes', () => {
  it('keeps the page as it was when an AI rewrites it seconds after the person typed', async () => {
    const { tool, ws, page } = await setup();
    const id = await page('Garden plan', 'My own line, typed just now');
    await tool('update_object', { id, mode: 'replace', blocks: [{ type: 'paragraph', text: 'A tidy new page' }] });
    const [version] = await ws().listVersions(id);
    expect(version?.reason).toBe('ai');
    expect(await ws().versionText(version.id)).toContain('My own line, typed just now');
  });

  it('lists each write with who made it and what it was, newest first', async () => {
    const { tool, ws, page } = await setup();
    const id = await page('Garden plan', 'Beans');
    const made = await tool('create_object', { type_name: 'Page', title: 'Seed list', blocks: [{ type: 'paragraph', text: 'Peas' }] });
    await tool('update_object', { id, mode: 'replace', blocks: [{ type: 'paragraph', text: 'Peas' }] });
    await tool('update_object', { id, blocks: [{ type: 'paragraph', text: 'More' }] });
    await tool('update_object', { id, title: 'Garden plan 2027' });
    await tool('add_todo', { text: 'Buy compost' });
    await tool('capture_inbox', { title: 'Ask about the shed' });
    const list = await ws().listAiChanges();
    expect(list.map((c) => [c.action, c.title, c.detail])).toEqual([
      ['create', 'Ask about the shed', null],
      ['add_todo', todayIso(), 'Buy compost'],
      ['details', 'Garden plan 2027', null],
      ['append', 'Garden plan', null],
      ['replace', 'Garden plan', null],
      ['create', 'Seed list', null],
    ]);
    expect(list.every((c) => c.client === 'Test client' && c.undoneAt === null)).toBe(true);
    expect(list.at(-1)?.objectId).toBe(made.id);
  });

  it('reading, and a write that was refused, leave nothing in the list', async () => {
    const { tool, ws, page } = await setup();
    const id = await page('Garden plan', 'Beans');
    await tool('get_object', { id });
    await tool('search', { query: 'beans' });
    await tool('update_object', { id, blocks: [{ type: 'nonsense' }] });
    await tool('update_object', { id, mode: 'replace', blocks: [{ type: 'paragraph', text: 'Beans' }], properties: { Nope: 1 } });
    expect(await ws().listAiChanges()).toEqual([]);
  });

  it('a write that failed half way is still listed, so it can be undone', async () => {
    const { tool, ws, page } = await setup();
    const id = await page('Garden plan', 'Beans');
    const res = await tool('update_object', { id, title: 'Renamed', properties: { Nope: 1 } });
    expect(res).toMatchObject({ isError: true });
    const [change] = await ws().listAiChanges();
    expect(change).toMatchObject({ action: 'details', objectId: id });
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(ws().objects.find((o) => o.id === id)?.title).toBe('Garden plan');
  });
});

describe('undoing what an AI client changed', () => {
  it('puts a rewritten page back', async () => {
    const { tool, ws, page, text } = await setup();
    const id = await page('Garden plan', 'Beans', 'Peas');
    await tool('update_object', { id, mode: 'replace', blocks: [{ type: 'paragraph', text: 'New' }] });
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(await text(id)).toBe('Beans\nPeas');
    expect((await ws().listAiChanges())[0].undoneAt).not.toBeNull();
    // A second click does nothing more.
    await ws().saveDoc(id, docOf('Beans', 'Peas', 'Later'));
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(await text(id)).toBe('Beans\nPeas\nLater');
  });

  it('keeps what the person typed on the page since, as the editor saves it', async () => {
    const { tool, ws, page, text } = await setup();
    const id = await page('Garden plan', 'Beans');
    await tool('update_object', { id, blocks: [{ type: 'heading', text: 'By the AI' }, { type: 'tasks', items: ['Buy seeds'] }] });
    const now = asEditorSaves(await ws().getDoc(id));
    await ws().saveDoc(id, asEditorSaves({ ...now, content: [para('Typed above'), ...(now.content ?? []), para('Typed below')] }));
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(await text(id)).toBe('Typed above\nBeans\nTyped below');
  });

  it('changes nothing when the person edited the very lines the AI wrote', async () => {
    const { tool, ws, page, text } = await setup();
    const id = await page('Garden plan', 'Beans');
    await tool('update_object', { id, mode: 'replace', blocks: [{ type: 'paragraph', text: 'By the AI' }] });
    await ws().saveDoc(id, docOf('By the AI, and me'));
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('overlap');
    expect(await text(id)).toBe('By the AI, and me');
    expect((await ws().listAiChanges())[0].undoneAt).toBeNull();
  });

  it('puts the title and properties back, but not one the person changed since', async () => {
    const { tool, ws, repos } = await setup();
    const { id: typeId } = await repos.objectTypes.create({ name: 'Trip', icon: 'box', color: 'blue', properties: [{ id: 'days', name: 'Days', kind: 'number' }, { id: 'where', name: 'Where', kind: 'text' }] });
    await ws().loadObjectTypes();
    const id = await ws().createObjectTitled('Lisbon', typeId);
    await ws().setPropertyValue(id, 'days', 2);
    await tool('update_object', { id, title: 'Porto', properties: { Days: 5, Where: 'Porto' } });
    await ws().setPropertyValue(id, 'where', 'Porto, by the river');
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    const o = ws().objects.find((x) => x.id === id)!;
    expect(o.title).toBe('Lisbon');
    expect(o.properties).toMatchObject({ days: 2, where: 'Porto, by the river' });
  });

  it('a page the AI made goes to the Trash, where it can come back', async () => {
    const { tool, ws } = await setup();
    const { id } = await tool('create_object', { type_name: 'Page', title: 'Seed list' });
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(ws().objects.some((o) => o.id === id)).toBe(false);
    expect(ws().trash.map((t) => t.id)).toContain(id);
  });

  it('takes an added to-do away and leaves the rest of the day', async () => {
    const { tool, ws, text } = await setup();
    await ws().captureBlock('today', '', para('Mine'));
    const day = await text(ws().objects.find((o) => o.title === todayIso())!.id);
    const { id: taskId } = await tool('add_todo', { text: 'Buy compost' });
    const daily = ws().tasks.find((t) => t.taskId === taskId)!.objectId;
    const doc = await ws().getDoc(daily);
    await ws().saveDoc(daily, asEditorSaves({ ...doc, content: [...(doc.content ?? []), para('Mine too')] }));
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(await text(daily)).toBe(`${day}\nMine too`);
    expect(ws().tasks.some((t) => t.taskId === taskId)).toBe(false);
  });

  it('puts a to-do back as it was', async () => {
    const { tool, ws } = await setup();
    const { id: taskId } = await tool('add_todo', { text: 'Buy compost', date: todayIso() });
    await tool('update_task', { id: taskId, state: 'done', due: addDays(todayIso(), 3) });
    const [change] = await ws().listAiChanges();
    expect(change).toMatchObject({ action: 'edit_todo', detail: 'Buy compost' });
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(ws().tasks.find((t) => t.taskId === taskId)).toMatchObject({ state: 'open', date: todayIso() });
  });

  it('takes back blocks an open editor added itself', async () => {
    const { tool, ws, page, text } = await setup();
    const id = await page('Garden plan', 'Beans');
    // The open editor takes the blocks into its own document and saves a moment later.
    const onAppend = (e: Event) => {
      const detail = (e as CustomEvent<AppendBlocks>).detail;
      detail.handled = true;
      void ws().saveDoc(id, asEditorSaves({ type: 'doc', content: [para('Beans'), ...detail.blocks] }));
    };
    document.addEventListener(APPEND_BLOCKS_EVENT, onAppend);
    try {
      await tool('update_object', { id, blocks: [{ type: 'paragraph', text: 'By the AI' }] });
    } finally {
      document.removeEventListener(APPEND_BLOCKS_EVENT, onAppend);
    }
    await expect.poll(() => text(id)).toBe('Beans\nBy the AI');
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(await text(id)).toBe('Beans');
  });

  it('is not called undone when the note could not be saved, a day\'s note included', async () => {
    const { tool, ws, repos } = await setup();
    await tool('add_todo', { text: 'Buy compost' });
    const [change] = await ws().listAiChanges();
    const save = vi.spyOn(repos.objectDocs, 'save').mockRejectedValue(new Error('database is locked'));
    await expect(ws().undoAiChange(change.id)).rejects.toThrow('database is locked');
    expect((await ws().listAiChanges())[0].undoneAt).toBeNull();
    save.mockRestore();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
  });

  it('keeps what was saved on the page while the undo ran', async () => {
    const { tool, ws, page, text, repos } = await setup();
    const id = await page('Garden plan', 'Beans');
    await tool('update_object', { id, blocks: [{ type: 'paragraph', text: 'By the AI' }] });
    const [change] = await ws().listAiChanges();
    // Another device's line lands between the undo's read and its save.
    const get = repos.objectDocs.get;
    let raced = false;
    vi.spyOn(repos.objectDocs, 'get').mockImplementation(async (objectId) => {
      const doc = await get(objectId);
      if (!raced && objectId === id) {
        raced = true;
        await repos.objectDocs.save(id, { ...doc!, content: [para('From the phone'), ...doc!.content!] });
      }
      return doc;
    });
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    vi.restoreAllMocks();
    expect(await text(id)).toBe('From the phone\nBeans');
  });

  it('takes away only its own to-do, though the day\'s list goes on after it', async () => {
    const { tool, ws, text } = await setup();
    await tool('add_todo', { text: 'By the AI' });
    const { objectId, doc } = await (async () => { const o = ws().objects.find((x) => x.title === todayIso())!; return { objectId: o.id, doc: await ws().getDoc(o.id) }; })();
    const list = doc.content!.at(-1)!;
    const mine = { type: 'taskItem', attrs: { id: 'mine', state: 'open', checked: false }, content: [para('Mine')] };
    await ws().saveDoc(objectId, { ...doc, content: [...doc.content!.slice(0, -1), { ...list, content: [...list.content!, mine] }] });
    const [change] = await ws().listAiChanges();
    expect(await ws().undoAiChange(change.id)).toBe('undone');
    expect(await text(objectId)).toMatch(/Mine$/);
    expect(await text(objectId)).not.toContain('By the AI');
  });

  it('a write that could not be listed is still reported done, so no client repeats it', async () => {
    const { tool, ws, page, text, repos } = await setup();
    const id = await page('Garden plan', 'Beans');
    vi.spyOn(repos.aiChanges, 'add').mockRejectedValue(new Error('disk full'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await tool('update_object', { id, blocks: [{ type: 'paragraph', text: 'By the AI' }] })).toMatchObject({ id });
    expect(warn).toHaveBeenCalled();
    vi.restoreAllMocks();
    expect(await text(id)).toBe('Beans\nBy the AI');
    expect(await ws().listAiChanges()).toEqual([]);
  });

  it('says so when the page is gone for good', async () => {
    const { tool, ws, repos } = await setup();
    const { id } = await tool('create_object', { type_name: 'Page', title: 'Seed list' });
    const [change] = await ws().listAiChanges();
    await ws().deleteObject(id);
    expect(await ws().undoAiChange(change.id)).toBe('gone');
    // Deleted for good, what the list kept of it goes too.
    await repos.trash.purge([id]);
    expect(await ws().listAiChanges()).toEqual([]);
  });
});
