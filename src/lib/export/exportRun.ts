import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../../types/domain';
import type { Attachment } from '../db/AttachmentRepo';
import { attachmentFileName, nameClaimer, safeFileName } from './fileNames';
import type { MarkdownContext } from './markdown';
import { noteMarkdown } from './note';

/** What an export reads: the workspace as the app holds it. */
export interface ExportSource {
  objects: AnnotoObject[];
  types: ObjectType[];
  tagsOf(objectId: string): string[];
  collectionName(collectionId: string): string | null;
  getDoc(objectId: string): Promise<ProseMirrorJSON>;
  loadAttachment(id: string): Promise<Attachment | null>;
}

/** Where an export writes: paths relative to the folder the person chose. */
export interface ExportSink {
  write(path: string, content: { text: string } | { base64: string }): Promise<void>;
}

export interface ExportSummary {
  notes: number;
  files: number;
  /** Files a note points to that are not on this device (never synced, or deleted). */
  missingFiles: number;
}

export interface ExportProgress { done: number; total: number }

export const ATTACHMENTS_FOLDER = 'attachments';

interface NotePath { folder: string; name: string }

/**
 * Everything, as an Obsidian-ready folder: `<Type>/<Title>.md` (daily notes are titled by date, so
 * `Daily Note/2026-12-04.md`), every saved file once in `attachments/`. Stops at the first failed write.
 */
export async function exportWorkspace(source: ExportSource, sink: ExportSink, onProgress?: (p: ExportProgress) => void): Promise<ExportSummary> {
  const paths = notePaths(source.objects, source.types);
  const linkText = workspaceLinks(source.objects, paths);
  const files = fileWriter(source, sink);
  const total = source.objects.length;
  onProgress?.({ done: 0, total });
  let done = 0;
  for (const object of source.objects) {
    const { folder, name } = paths.get(object.id)!;
    await writeNote(object, `${folder}/${name}.md`, `../${ATTACHMENTS_FOLDER}/`, linkText, source, sink, files);
    onProgress?.({ done: ++done, total });
  }
  return { notes: total, ...files.counts() };
}

/** One object as `fileName` (in the folder the person chose), its saved files in `attachments/` beside it. */
export async function exportObject(objectId: string, fileName: string, source: ExportSource, sink: ExportSink): Promise<ExportSummary> {
  const object = source.objects.find((o) => o.id === objectId);
  if (!object) throw new Error('This object no longer exists.');
  const byId = new Map(source.objects.map((o) => [o.id, o]));
  const linkText = (id: string | null, label: string): string => {
    const target = id ? byId.get(id) : undefined;
    return target ? withAlias(safeFileName(target.title), target.title) : cleanAlias(label);
  };
  const files = fileWriter(source, sink);
  await writeNote(object, fileName, `${ATTACHMENTS_FOLDER}/`, linkText, source, sink, files);
  return { notes: 1, ...files.counts() };
}

async function writeNote(
  object: AnnotoObject, path: string, filePrefix: string, linkText: MarkdownContext['link'],
  source: ExportSource, sink: ExportSink, files: ReturnType<typeof fileWriter>,
): Promise<void> {
  const doc = await source.getDoc(object.id);
  const saved = new Map<string, string | null>();
  for (const id of attachmentIds(doc)) saved.set(id, await files.save(id));
  const ctx: MarkdownContext = {
    link: linkText,
    file: (id) => { const name = saved.get(id); return name ? filePrefix + name : null; },
    collectionName: (id) => source.collectionName(id),
  };
  const type = source.types.find((t) => t.id === object.typeId);
  await sink.write(path, { text: noteMarkdown({ object, type, tags: source.tagsOf(object.id), doc }, ctx) });
}

/** Writes each saved file once, remembering its name (null: not on this device). */
function fileWriter(source: ExportSource, sink: ExportSink) {
  const names = new Map<string, string | null>();
  let written = 0;
  return {
    async save(id: string): Promise<string | null> {
      if (names.has(id)) return names.get(id)!;
      const file = await source.loadAttachment(id);
      const name = file ? attachmentFileName(file) : null;
      if (file && name) {
        await sink.write(`${ATTACHMENTS_FOLDER}/${name}`, { base64: file.data });
        written++;
      }
      names.set(id, name);
      return name;
    },
    counts: () => ({ files: written, missingFiles: [...names.values()].filter((n) => n === null).length }),
  };
}

/** Folder per type, unique file names per folder; the oldest object keeps the bare title. */
function notePaths(objects: AnnotoObject[], types: ObjectType[]): Map<string, NotePath> {
  const claimFolder = nameClaimer();
  claimFolder(ATTACHMENTS_FOLDER);
  const folders = new Map(types.map((t) => [t.id, claimFolder(safeFileName(t.name, 'Objects'))]));
  const claimers = new Map<string, (name: string) => string>();
  const oldestFirst = [...objects].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return new Map(oldestFirst.map((o) => {
    // An object whose type is gone still gets a folder.
    if (!folders.has(o.typeId)) folders.set(o.typeId, claimFolder('Objects'));
    const folder = folders.get(o.typeId)!;
    if (!claimers.has(folder)) claimers.set(folder, nameClaimer());
    return [o.id, { folder, name: claimers.get(folder)!(safeFileName(o.title)) }];
  }));
}

/** `[[Name]]` when the name is unique in the export, `[[Folder/Name]]` when two folders share it; the title as alias. */
function workspaceLinks(objects: AnnotoObject[], paths: Map<string, NotePath>): MarkdownContext['link'] {
  const count = new Map<string, number>();
  for (const { name } of paths.values()) count.set(name.toLowerCase(), (count.get(name.toLowerCase()) ?? 0) + 1);
  const titles = new Map(objects.map((o) => [o.id, o.title]));
  return (id, label) => {
    const path = id ? paths.get(id) : undefined;
    if (!id || !path) return cleanAlias(label);
    const target = count.get(path.name.toLowerCase())! > 1 ? `${path.folder}/${path.name}` : path.name;
    return withAlias(target, titles.get(id) ?? '', path.name);
  };
}

function withAlias(target: string, title: string, name = target): string {
  const alias = cleanAlias(title);
  return alias && (alias !== name || target !== name) ? `${target}|${alias}` : target;
}

/** `|`, brackets and line breaks would end the link early. */
const cleanAlias = (text: string): string => text.replace(/[|[\]]/g, '').replace(/\s+/g, ' ').trim();

function attachmentIds(doc: ProseMirrorJSON): string[] {
  const ids = new Set<string>();
  const walk = (n: ProseMirrorJSON) => {
    if (typeof n.attrs?.attachmentId === 'string') ids.add(n.attrs.attachmentId);
    n.content?.forEach(walk);
  };
  walk(doc);
  return [...ids];
}
