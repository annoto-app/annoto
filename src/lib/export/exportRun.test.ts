import { describe, expect, it, vi } from 'vitest';
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../../types/domain';
import type { Attachment } from '../db/AttachmentRepo';
import { exportObject, exportWorkspace, type ExportSink, type ExportSource } from './exportRun';

const type = (id: string, name: string): ObjectType => ({ id, name, icon: null, color: null, isBuiltin: false, properties: [], createdAt: '', updatedAt: '' });
let seq = 0;
const obj = (id: string, typeId: string, title: string): AnnotoObject => ({
  id, typeId, title, properties: null, inbox: false, createdAt: `2026-12-01T00:00:${String(seq++).padStart(2, '0')}.000Z`, updatedAt: '2026-12-02T00:00:00.000Z',
});
const para = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
const link = (targetId: string, label = 'old label'): ProseMirrorJSON => ({ type: 'wikilink', attrs: { targetId, label } });
const image = (attachmentId: string): ProseMirrorJSON => ({ type: 'image', attrs: { attachmentId, title: 'Pic', caption: '' } });

const TYPES = [type('page', 'Page'), type('daily', 'Daily Note'), type('project', 'Project'), type('att', 'Attachments')];

function setup(objects: AnnotoObject[], docs: Record<string, ProseMirrorJSON> = {}, files: Record<string, Attachment> = {}) {
  const written = new Map<string, string>();
  const loads: string[] = [];
  const source: ExportSource = {
    objects,
    types: TYPES,
    tagsOf: (id) => (id === 'p1' ? ['work'] : []),
    collectionName: () => null,
    getDoc: async (id) => docs[id] ?? { type: 'doc' },
    loadAttachment: async (id) => { loads.push(id); return files[id] ?? null; },
  };
  const sink: ExportSink = {
    write: async (path, content) => { written.set(path, 'text' in content ? content.text : `base64:${content.base64}`); },
  };
  return { source, sink, written, loads };
}

const body = (md: string | undefined) => md?.split('\n---\n')[1]?.trim();

describe('exportWorkspace', () => {
  it('writes nothing for an empty workspace', async () => {
    const { source, sink, written } = setup([]);
    expect(await exportWorkspace(source, sink)).toEqual({ notes: 0, files: 0, missingFiles: 0 });
    expect(written.size).toBe(0);
  });

  it('puts each object in its type folder and daily notes under their date', async () => {
    const { source, sink, written } = setup([obj('p1', 'page', 'Weekly review'), obj('d1', 'daily', '2026-12-04'), obj('x1', 'project', 'Café ☕ launch')]);
    await exportWorkspace(source, sink);
    expect([...written.keys()].sort()).toEqual(['Daily Note/2026-12-04.md', 'Page/Weekly review.md', 'Project/Café ☕ launch.md']);
    expect(written.get('Page/Weekly review.md')).toContain('tags:\n  - work');
  });

  it('numbers duplicate titles, oldest first, ignoring case', async () => {
    const { source, sink, written } = setup([obj('a', 'page', 'Ideas'), obj('b', 'page', 'ideas'), obj('c', 'page', 'Ideas'), obj('e', 'page', '')]);
    await exportWorkspace(source, sink);
    expect([...written.keys()].sort()).toEqual(['Page/Ideas.md', 'Page/Untitled.md', 'Page/ideas 2.md', 'Page/Ideas 3.md'].sort());
  });

  it('makes titles safe file names and keeps the real title in the links', async () => {
    const objects = [obj('a', 'page', 'Q3 / Q4 plan'), obj('b', 'page', 'Ideas'), obj('c', 'page', 'Ideas'), obj('d', 'page', 'Links')];
    const { source, sink, written } = setup(objects, { d: para(link('a'), link('b'), link('c'), link('gone', 'Deleted [x] note')) });
    await exportWorkspace(source, sink);
    expect(written.has('Page/Q3 - Q4 plan.md')).toBe(true);
    expect(body(written.get('Page/Links.md'))).toBe('[[Q3 - Q4 plan|Q3 / Q4 plan]][[Ideas]][[Ideas 2|Ideas]][[Deleted x note]]');
  });

  it('links by folder when two types hold the same name', async () => {
    const { source, sink, written } = setup([obj('a', 'page', 'Atlas'), obj('b', 'project', 'Atlas'), obj('c', 'page', 'Hub')], { c: para(link('a'), link('b')) });
    await exportWorkspace(source, sink);
    expect(body(written.get('Page/Hub.md'))).toBe('[[Page/Atlas|Atlas]][[Project/Atlas|Atlas]]');
  });

  it('copies each file once into attachments/ and links it relatively', async () => {
    const files: Record<string, Attachment> = { f1: { id: 'f1aaaaaa-1', name: 'shot.png', mime: 'image/png', size: 3, data: 'AAA=' } };
    const docs = { a: { type: 'doc', content: [image('f1'), image('lost')] }, b: { type: 'doc', content: [image('f1')] } };
    const { source, sink, written, loads } = setup([obj('a', 'page', 'One'), obj('b', 'page', 'Two')], docs, files);
    expect(await exportWorkspace(source, sink)).toEqual({ notes: 2, files: 1, missingFiles: 1 });
    expect(written.get('attachments/shot-f1aaaaaa.png')).toBe('base64:AAA=');
    expect(body(written.get('Page/One.md'))).toBe('![Pic](../attachments/shot-f1aaaaaa.png)');
    expect(body(written.get('Page/Two.md'))).toBe('![Pic](../attachments/shot-f1aaaaaa.png)');
    expect(loads.filter((id) => id === 'f1')).toHaveLength(1);
  });

  it('links a daily note by its date, and files an object whose type is gone under Objects/', async () => {
    const { source, sink, written } = setup([obj('d1', 'daily', '2026-12-04'), obj('o', 'deleted-type', 'Orphan')], { o: para(link('d1')) });
    await exportWorkspace(source, sink);
    expect(body(written.get('Objects/Orphan.md'))).toBe('[[2026-12-04]]');
  });

  it('never lets a type folder take the attachments folder', async () => {
    const { source, sink, written } = setup([obj('a', 'att', 'Receipt')]);
    await exportWorkspace(source, sink);
    expect([...written.keys()]).toEqual(['Attachments 2/Receipt.md']);
  });

  it('reports progress note by note', async () => {
    const { source, sink } = setup([obj('a', 'page', 'One'), obj('b', 'page', 'Two')]);
    const progress = vi.fn();
    await exportWorkspace(source, sink, progress);
    expect(progress.mock.calls).toEqual([[{ done: 0, total: 2 }], [{ done: 1, total: 2 }], [{ done: 2, total: 2 }]]);
  });

  it('stops at the first failed write', async () => {
    const { source } = setup([obj('a', 'page', 'One'), obj('b', 'page', 'Two')]);
    const write = vi.fn().mockRejectedValue(new Error('disk full'));
    await expect(exportWorkspace(source, { write })).rejects.toThrow('disk full');
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe('exportObject', () => {
  it('writes one note under the chosen name, its files beside it, links by title', async () => {
    const files: Record<string, Attachment> = { f1: { id: 'f1aaaaaa-1', name: 'shot.png', mime: 'image/png', size: 3, data: 'AAA=' } };
    const docs = { a: { type: 'doc', content: [image('f1'), { type: 'paragraph', content: [link('b')] }] } };
    const { source, sink, written } = setup([obj('a', 'page', 'One'), obj('b', 'project', 'Q3 / Q4')], docs, files);
    expect(await exportObject('a', 'My one.md', source, sink)).toEqual({ notes: 1, files: 1, missingFiles: 0 });
    expect([...written.keys()].sort()).toEqual(['My one.md', 'attachments/shot-f1aaaaaa.png']);
    expect(body(written.get('My one.md'))).toBe('![Pic](attachments/shot-f1aaaaaa.png)\n\n[[Q3 - Q4|Q3 / Q4]]');
  });

  it('fails clearly when the object is gone', async () => {
    const { source, sink } = setup([]);
    await expect(exportObject('nope', 'x.md', source, sink)).rejects.toThrow('This object no longer exists.');
  });
});
