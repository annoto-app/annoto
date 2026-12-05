import type { PropertyDef, ProseMirrorJSON } from '../../types/domain';
import type { Repos } from '../db/index';
import type { VersionReason } from '../db/VersionRepo';
import { newId } from '../db/ids';
import { dedupeTodoIds, docPlainText } from '../editor/doc';
import { extractLinkEdges } from '../editor/wikilink';
import { extractRelations } from '../types/objectRelations';
import { FILE_REF, NOTE_REF, type ImportPlan, type ImportSource, type ImportWarning, type PlannedNote } from './plan';

/** What to do with a note already in Annoto: leave it, or import it again as a copy (a day gets the text added). */
export type DuplicateMode = 'skip' | 'copy';

export interface ImportSummary {
  /** New objects. */
  notes: number;
  /** Daily notes whose text went to the end of a day already in Annoto. */
  addedToDays: number;
  /** Notes left out because they are already in Annoto. */
  skipped: number;
  files: number;
  /** Stopped before the end: what was imported stays. */
  cancelled: boolean;
  /** Files that went missing between the preview and the import. */
  warnings: ImportWarning[];
}

export interface ImportProgress { done: number; total: number }

export type Action = { kind: 'skip' } | { kind: 'create'; id: string } | { kind: 'append'; id: string };

/** The object each note becomes (or already is), decided before anything is written so links can point at it. */
export function actions(plan: ImportPlan, mode: DuplicateMode, taken: Set<string>): Action[] {
  const claimed = new Set<string>();
  return plan.notes.reduce<Action[]>((done, n) => {
    if (n.sameDayAs !== undefined) {
      // A second file for one day: its text joins the first, wherever that goes.
      const first = done[n.sameDayAs];
      return [...done, first.kind === 'skip' ? first : { kind: 'append', id: first.id }];
    }
    return [...done, action(n, mode, taken, claimed)];
  }, []);
}

function action(n: PlannedNote, mode: DuplicateMode, taken: Set<string>, claimed: Set<string>): Action {
  if (n.duplicateOf && mode === 'skip') return { kind: 'skip' };
  if (n.duplicateOf && n.daily) return { kind: 'append', id: n.duplicateOf };
  const id = taken.has(n.id) || claimed.has(n.id) ? newId() : n.id;
  claimed.add(id);
  return { kind: 'create', id };
}

/**
 * Writes a plan into the workspace: types and properties first, then each note (object, properties, body, tags,
 * files), then the links between them. Never touches the source. Cancelling stops between two notes; links to notes
 * not imported then become text.
 */
export async function runImport(
  repos: Repos, plan: ImportPlan, source: Pick<ImportSource, 'readFile'>, mode: DuplicateMode,
  opts: { onProgress?: (p: ImportProgress) => void; signal?: AbortSignal } = {},
): Promise<ImportSummary> {
  // An id in the Trash stays its object's: Restore brings it back under it.
  const taken = new Set([...(await repos.objects.findAll()).map((o) => o.id), ...(await repos.trash.list()).map((t) => t.id)]);
  const plannedActions = actions(plan, mode, taken);
  const idOf = (i: number): string | null => {
    const a = plannedActions[i];
    if (a.kind !== 'skip') return a.id;
    const n = plan.notes[i];
    return n.duplicateOf ?? (n.sameDayAs !== undefined ? plan.notes[n.sameDayAs].duplicateOf : null);
  };
  const toWrite = plan.notes.flatMap((note, i) => {
    const action = plannedActions[i];
    return action.kind === 'skip' ? [] : [{ note, action }];
  });
  const typeIds = await writeTypes(repos, plan, toWrite.filter((w) => w.action.kind === 'create').map((w) => w.note));
  const files = fileSaver(repos, source, plan.files);
  const tagId = tagFinder(repos);
  const warnings: ImportWarning[] = [];
  const written: Written[] = [];
  const counts = { notes: 0, addedToDays: 0 };
  let cancelled = false;
  opts.onProgress?.({ done: 0, total: toWrite.length });

  try {
    for (const { note, action } of toWrite) {
      if (opts.signal?.aborted) { cancelled = true; break; }
      written.push(await writeNote(repos, note, action, { idOf, typeIds, files, tagId, warnings }));
      if (action.kind === 'append') counts.addedToDays++;
      else counts.notes++;
      opts.onProgress?.({ done: written.length, total: toWrite.length });
    }
  } finally {
    // Also after a failure: what was written gets its links. Links to notes never written become text.
    const done = new Set(written.map((w) => w.id));
    const missing = new Set(toWrite.filter((w) => w.action.kind === 'create' && !done.has(w.action.id)).map((w) => w.action.id));
    await linkAll(repos, written, missing);
  }
  return { ...counts, skipped: plannedActions.filter((a) => a.kind === 'skip').length, files: files.count(), cancelled, warnings };
}

interface Written { id: string; doc: ProseMirrorJSON | null; properties: Record<string, unknown>; typeId: string }

interface WriteDeps {
  idOf: (i: number) => string | null;
  typeIds: Map<string, string>;
  files: ReturnType<typeof fileSaver>;
  tagId: (name: string) => Promise<string>;
  warnings: ImportWarning[];
}

/** One note: a new object (properties, body, tags, files), or its text at the end of a day. */
async function writeNote(repos: Repos, note: PlannedNote, action: Exclude<Action, { kind: 'skip' }>, deps: WriteDeps): Promise<Written> {
  const saved = await deps.files.saveAll(filePaths(note.doc), note.path, deps.warnings);
  const doc = note.doc ? withIds(note.doc, refId(deps.idOf), (path) => saved.get(path) ?? null) : null;
  const typeId = deps.typeIds.get(note.type)!;
  if (action.kind === 'append') {
    const day = await repos.objectDocs.get(action.id);
    const merged: ProseMirrorJSON = { type: 'doc', content: [...(day?.content ?? []), ...(doc?.content ?? [])] };
    // The day as it was goes to its version history: an import that went wrong can be taken back.
    return { id: action.id, doc: await saveDoc(repos, action.id, note.title, merged, 'import'), properties: {}, typeId };
  }
  const properties = mapValues(note.properties, refId(deps.idOf));
  await repos.objects.create({ id: action.id, typeId, title: note.title, inbox: note.inbox, ...(note.createdAt ? { createdAt: note.createdAt } : {}) });
  if (Object.keys(properties).length) await repos.objects.update(action.id, { properties });
  const stored = doc ? await saveDoc(repos, action.id, note.title, doc) : null;
  if (!doc) await repos.search.indexObject({ objectId: action.id, title: note.title, body: '' });
  for (const name of note.tags) await repos.tags.addTag(action.id, await deps.tagId(name));
  return { id: action.id, doc: stored, properties, typeId };
}

/** Saves a body, each to-do with its own id as the editor gives one (Tasks lists it), and indexes it for search. */
async function saveDoc(repos: Repos, id: string, title: string, doc: ProseMirrorJSON, keep?: VersionReason): Promise<ProseMirrorJSON> {
  const withTodoIds = dedupeTodoIds(doc, new Set()) ?? doc;
  await repos.objectDocs.save(id, withTodoIds, keep);
  await repos.search.indexObject({ objectId: id, title, body: docPlainText(withTodoIds) });
  return withTodoIds;
}

/** The types the written notes use: new ones made, existing ones given the new properties and label choices. */
async function writeTypes(repos: Repos, plan: ImportPlan, created: PlannedNote[]): Promise<Map<string, string>> {
  const used = new Set(created.flatMap((n) => Object.keys(n.properties)));
  const ids = new Map<string, string>();
  for (const [key, type] of plan.types) {
    if (type.existingId) ids.set(key, type.existingId);
  }
  for (const key of new Set(created.map((n) => n.type))) {
    const planned = plan.types.get(key)!;
    if (!planned.existingId) {
      const made = await repos.objectTypes.create({ name: planned.name, properties: planned.properties.filter((d) => used.has(d.id)) });
      ids.set(key, made.id);
      continue;
    }
    const current = await repos.objectTypes.findById(planned.existingId);
    if (!current) throw new Error(`The type “${planned.name}” was deleted during the import.`);
    const next = mergeProperties(current.properties, planned.properties, used);
    if (next !== current.properties) await repos.objectTypes.update(current.id, { properties: next });
  }
  return ids;
}

/** The type's properties with the label choices the import adds, then the new properties a written note uses. */
function mergeProperties(current: PropertyDef[], planned: PropertyDef[], used: Set<string>): PropertyDef[] {
  const plannedById = new Map(planned.map((d) => [d.id, d]));
  let changed = false;
  const kept = current.map((d) => {
    const extra = (plannedById.get(d.id)?.choices ?? []).filter((c) => !(d.choices ?? []).includes(c));
    if (!extra.length) return d;
    changed = true;
    return { ...d, choices: [...(d.choices ?? []), ...extra] };
  });
  const known = new Set(current.map((d) => d.id));
  const added = planned.filter((d) => !known.has(d.id) && used.has(d.id));
  return changed || added.length ? [...kept, ...added] : current;
}

/** Saves each file once, for the first note that shows it. */
function fileSaver(repos: Repos, source: Pick<ImportSource, 'readFile'>, mimes: Map<string, string>) {
  const ids = new Map<string, string | null>();
  return {
    async saveAll(paths: string[], notePath: string, warnings: ImportWarning[]): Promise<Map<string, string | null>> {
      for (const path of paths.filter((p) => !ids.has(p))) {
        const data = await source.readFile(path).catch(() => null);
        if (data === null) {
          warnings.push({ kind: 'missingFile', path: notePath, detail: path });
          ids.set(path, null);
          continue;
        }
        // base64: four characters for every three bytes, less the padding.
        const size = Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
        const mime = mimes.get(path) ?? 'application/octet-stream';
        ids.set(path, await repos.attachments.create({ name: path.slice(path.lastIndexOf('/') + 1), mime, size, data }));
      }
      return ids;
    },
    count: () => [...ids.values()].filter(Boolean).length,
  };
}

/** Each tag name made (or found) once. */
function tagFinder(repos: Repos): (name: string) => Promise<string> {
  const ids = new Map<string, string>();
  return async (name) => {
    const key = name.toLowerCase();
    if (!ids.has(key)) ids.set(key, (await repos.tags.findOrCreate(name)).id);
    return ids.get(key)!;
  };
}

/** The files a planned body shows. */
export function filePaths(doc: ProseMirrorJSON | null): string[] {
  const out = new Set<string>();
  const walk = (n: ProseMirrorJSON) => {
    const id = n.attrs?.attachmentId;
    if (typeof id === 'string' && id.startsWith(FILE_REF)) out.add(id.slice(FILE_REF.length));
    n.content?.forEach(walk);
  };
  if (doc) walk(doc);
  return [...out];
}

/** NOTE_REF + index → that note's object id. Any other id (an object already in Annoto) stays. */
const refId = (idOf: (i: number) => string | null) => (ref: string): string | null =>
  ref.startsWith(NOTE_REF) ? idOf(Number(ref.slice(NOTE_REF.length))) : ref;

/** Object property values (lists of ids) through `id`; a target with none is left out. */
function mapValues(properties: Record<string, unknown>, id: (ref: string) => string | null): Record<string, unknown> {
  return Object.fromEntries(Object.entries(properties).map(([k, v]) => [
    k, Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? id(x) : x)).filter((x) => x !== null) : v,
  ]));
}

/** Nodes the editor won't take empty. */
const NEEDS_BLOCK = new Set(['doc', 'listItem', 'taskItem', 'blockquote']);

/**
 * The body with real ids: links and embeds to `noteId`, files to `fileId`. A link whose target has none becomes its
 * label; an embed or a file with none is left out.
 */
export function withIds(doc: ProseMirrorJSON, noteId: (ref: string) => string | null, fileId: (path: string) => string | null): ProseMirrorJSON {
  const map = (n: ProseMirrorJSON): ProseMirrorJSON | null => {
    const a = n.attrs ?? {};
    if (n.type === 'wikilink' && typeof a.targetId === 'string') {
      const id = noteId(a.targetId);
      return id ? { ...n, attrs: { ...a, targetId: id } } : { type: 'text', text: String(a.label ?? '') || ' ' };
    }
    if (n.type === 'objectEmbed' && typeof a.objectId === 'string') {
      const id = noteId(a.objectId);
      return id ? { ...n, attrs: { ...a, objectId: id } } : null;
    }
    if (typeof a.attachmentId === 'string' && a.attachmentId.startsWith(FILE_REF)) {
      const id = fileId(a.attachmentId.slice(FILE_REF.length));
      return id ? { ...n, attrs: { ...a, attachmentId: id } } : null;
    }
    if (!n.content) return n;
    const content = n.content.map(map).filter((c): c is ProseMirrorJSON => c !== null);
    // A block left empty by a dropped embed keeps the shape the editor needs.
    return { ...n, content: !content.length && NEEDS_BLOCK.has(n.type) ? [{ type: 'paragraph' }] : content };
  };
  return map(doc) ?? { type: 'doc' };
}

/** Indexes the links and relations of what was written. After a cancel, links to notes never written become text. */
async function linkAll(
  repos: Repos, written: Written[], missing: Set<string>,
): Promise<void> {
  const types = new Map((await repos.objectTypes.findAll()).map((t) => [t.id, t.properties]));
  const present = (id: string): string | null => (missing.has(id) ? null : id);
  for (const w of written) {
    let doc = w.doc;
    if (doc && missing.size && extractLinkEdges(doc).some((id) => missing.has(id))) {
      doc = withIds(doc, present, (id) => id);
      await repos.objectDocs.save(w.id, doc);
    }
    let properties = w.properties;
    if (missing.size && Object.values(properties).some((v) => Array.isArray(v) && v.some((x) => missing.has(x as string)))) {
      properties = mapValues(properties, present);
      await repos.objects.update(w.id, { properties });
    }
    if (doc) await repos.links.syncForObject(w.id, extractLinkEdges(doc));
    const defs = types.get(w.typeId) ?? [];
    if (defs.some((d) => d.kind === 'object')) await repos.relations.syncForObject({ sourceObjectId: w.id, edges: extractRelations(defs, properties) });
  }
}
