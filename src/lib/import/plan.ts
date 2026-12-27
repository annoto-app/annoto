import type { AnnotoObject, ObjectType, PropertyDef, ProseMirrorJSON } from '../../types/domain';
import { dailyObjectId, newId } from '../db/ids';
import { parseMarkdown, type MarkdownReadContext } from '../editor/markdown/parseMarkdown';
import { wikilinkNodeJSON } from '../editor/wikilink';
import { MAX_ATTACHMENT_BYTES } from '../media/media';
import { readFrontMatter, type FrontMatterValue } from './frontMatter';
import { NOTE_FILE, baseName, dirOf, extOf, isFileTarget, joinPath, mediaOf, stemOf } from './paths';
import { asText, convertValue, inferKind, linkName, propertyEntries } from './properties';

/** Where an import reads: a folder (or one note) the person chose. Paths are relative to it. */
export interface ImportSource {
  /** What the person chose, as they know it (a full path). */
  label: string;
  /** Every file under the folder; for one note, just that note. */
  files: { path: string; size: number }[];
  /** One note chosen: the files it shows are looked for beside it, not in a listing. */
  single: boolean;
  /** The texts of these notes, null for one that could not be read. */
  readTexts(paths: string[]): Promise<(string | null)[]>;
  /** A file's bytes as base64, null when it is not there. */
  readFile(path: string): Promise<string | null>;
}

/** The workspace an import lands in: what is already there. */
export interface ImportWorkspace {
  objects: Pick<AnnotoObject, 'id' | 'typeId' | 'title'>[];
  types: ObjectType[];
  pageTypeId: string;
  dailyNoteTypeId: string | null;
}

export type WarningKind = 'unreadable' | 'frontMatter' | 'missingLink' | 'missingFile' | 'otherFile' | 'propertyText' | 'propertyList';

export interface ImportWarning {
  kind: WarningKind;
  /** The note it is about. */
  path: string;
  /** What in it: a link's target, a file's path, a property's name. */
  detail?: string;
}

/** A type the import uses: one already there, or one it makes. */
export interface PlannedType {
  /** null: made by the import. */
  existingId: string | null;
  /** Page and Daily Note: they hold no properties. */
  builtin: boolean;
  name: string;
  /** Its properties after the import: those it had, then the new ones. */
  properties: PropertyDef[];
  /** How many of `properties` it had before: the rest are new. */
  known: number;
}

export interface PlannedNote {
  path: string;
  title: string;
  /** Key into ImportPlan.types. */
  type: string;
  /** A Daily note: its title is its day. */
  daily: boolean;
  /** The id it gets: the `annoto-id` it was exported with when free, the day's id for a daily note. */
  id: string;
  /** The object already in Annoto this note is: the same `annoto-id`, or the same type and title. */
  duplicateOf: string | null;
  /** A second note for a day an earlier note of the import already has (its index): its text goes to that day. */
  sameDayAs?: number;
  createdAt: string | null;
  inbox: boolean;
  tags: string[];
  /** Property values by property id; a link to another imported note as NOTE_REF + its index. */
  properties: Record<string, unknown>;
  /** The body; links and files point at NOTE_REF / FILE_REF until the import gives them ids. */
  doc: ProseMirrorJSON | null;
}

export interface ImportPlan {
  label: string;
  notes: PlannedNote[];
  types: Map<string, PlannedType>;
  /** Files the notes show, by path, with their type. */
  files: Map<string, string>;
  warnings: ImportWarning[];
}

export interface PlanProgress { done: number; total: number }

/** A link to an imported note, until it has an id: NOTE_REF + its index in ImportPlan.notes. */
export const NOTE_REF = '\u0000note:';
/** A file in the folder, until it is saved: FILE_REF + its path. */
export const FILE_REF = '\u0000file:';

/** Notes larger than this are left out: no note is, and reading one would stall the app. */
export const MAX_NOTE_BYTES = 5 * 1024 * 1024;
const READ_BATCH = 200;
/** Notes parsed between two breaks, so a large vault doesn't freeze the window. */
const PARSE_SLICE = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The type a note without one gets when it has properties. */
export const NOTE_TYPE = 'Note';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const lower = (s: string): string => s.normalize('NFC').toLowerCase();
const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const isRealDay = (s: string): boolean => DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

function checkAbort(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('The import was cancelled.', 'AbortError');
}

interface Head {
  path: string;
  title: string;
  typeKey: string;
  daily: boolean;
  aliases: string[];
  data: Record<string, FrontMatterValue>;
  body: string;
}

/**
 * Reads every note under the source and works out what importing it would do, writing nothing: the notes with their
 * type, properties, tags and body, the types and properties it adds, the files it copies, what it can't bring over.
 */
export async function planImport(
  source: ImportSource, workspace: ImportWorkspace, opts: { onProgress?: (p: PlanProgress) => void; signal?: AbortSignal } = {},
): Promise<ImportPlan> {
  const warnings: ImportWarning[] = [];
  const notePaths = source.files.filter((f) => NOTE_FILE.test(f.path));
  for (const f of notePaths.filter((n) => n.size > MAX_NOTE_BYTES)) warnings.push({ kind: 'unreadable', path: f.path });
  const paths = notePaths.filter((f) => f.size <= MAX_NOTE_BYTES).map((f) => f.path);
  const total = paths.length * 2;
  const texts: (string | null)[] = [];
  for (let i = 0; i < paths.length; i += READ_BATCH) {
    checkAbort(opts.signal);
    texts.push(...(await source.readTexts(paths.slice(i, i + READ_BATCH))));
    opts.onProgress?.({ done: texts.length, total });
  }

  const types = new Map<string, PlannedType>(workspace.types.map((t) => [`id:${t.id}`, { existingId: t.id, builtin: t.isBuiltin, name: t.name, properties: t.properties, known: t.properties.length }]));
  const typeByName = new Map(workspace.types.map((t) => [lower(t.name), `id:${t.id}`]));
  const heads: Head[] = [];
  paths.forEach((path, i) => {
    const text = texts[i];
    if (text === null) { warnings.push({ kind: 'unreadable', path }); return; }
    const { data, body, unread } = readFrontMatter(text);
    if (unread) warnings.push({ kind: 'frontMatter', path });
    heads.push(head(path, data, body, workspace, types, typeByName));
  });

  const notes = assignIds(heads, workspace, types);
  const findNote = noteFinder(heads, workspace.objects);
  const defs = planProperties(heads, types);
  const files = new Map<string, string>();
  const fileFinder = fileResolver(source);

  for (let i = 0; i < heads.length; i++) {
    if (i % PARSE_SLICE === 0) {
      opts.onProgress?.({ done: paths.length + i, total });
      await yieldToUi();
      checkAbort(opts.signal); // after the pause: that is when Cancel can be pressed
    }
    const h = heads[i];
    const warn = (kind: WarningKind, detail?: string) => warnings.push({ kind, path: h.path, ...(detail ? { detail } : {}) });
    const tags = new Map<string, string>();
    const addTag = (raw: string) => {
      const name = raw.replace(/^#/, '').trim();
      if (name && !tags.has(lower(name))) tags.set(lower(name), name);
    };
    tagValues(h.data.tags ?? h.data.tag).forEach(addTag);
    const ctx = bodyContext(h, { findNote, fileFinder, files, warn, addTag });
    const listed = types.get(h.typeKey)!.builtin ? listedProperties(h, ctx, warn) : [];
    const blocks = [...listed, ...withoutTitleHeading(parseMarkdown(h.body, ctx), h.title)];
    notes[i].tags = [...tags.values()];
    notes[i].doc = blocks.length ? { type: 'doc', content: blocks } : null;
    notes[i].properties = noteProperties(h, defs, types, findNote, warn);
  }
  opts.onProgress?.({ done: total, total });
  return { label: source.label, notes, types, files, warnings };
}

/** A note's title, type and whether it is a day, from its front matter and file name. */
function head(
  path: string, data: Record<string, FrontMatterValue>, body: string, workspace: ImportWorkspace,
  types: Map<string, PlannedType>, typeByName: Map<string, string>,
): Head {
  const stem = stemOf(path);
  const named = typeof data.title === 'string' || typeof data.title === 'number' ? String(data.title).trim() : '';
  const given = typeof data.type === 'string' ? (linkName(data.type) ?? data.type).trim() : '';
  const day = [named, stem].find(isRealDay);
  const daily = Boolean(workspace.dailyNoteTypeId && day && (!given || lower(given) === 'daily note'));
  // A Page holds no properties: a note without a type that has some becomes a Note, a type the import makes.
  const typeName = given && lower(given) !== 'daily note' ? given : propertyEntries(data).length ? NOTE_TYPE : '';
  let typeKey = `id:${workspace.pageTypeId}`;
  if (daily) typeKey = `id:${workspace.dailyNoteTypeId}`;
  else if (typeName) {
    typeKey = typeByName.get(lower(typeName)) ?? `new:${lower(typeName)}`;
    if (!types.has(typeKey)) types.set(typeKey, { existingId: null, builtin: false, name: typeName, properties: [], known: 0 });
  }
  const alias = data.aliases ?? data.alias;
  const aliases = (Array.isArray(alias) ? alias : [alias]).filter((a) => typeof a === 'string' || typeof a === 'number').map(String);
  return { path, title: daily ? day! : named || stem, typeKey, daily, aliases, data, body };
}

/** `tags: [a, b]`, `tags: a, b` or `tags: a b`: each a name. */
function tagValues(v: FrontMatterValue | undefined): string[] {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== '').map(String);
  if (typeof v === 'string') return v.split(/[,\s]+/).filter(Boolean);
  return typeof v === 'number' ? [String(v)] : [];
}

/** Ids, and which notes are already in Annoto. Each note's id is fixed now, so links can point at it. */
function assignIds(heads: Head[], workspace: ImportWorkspace, types: Map<string, PlannedType>): PlannedNote[] {
  const existing = new Set(workspace.objects.map((o) => o.id));
  const byTypeTitle = new Map(workspace.objects.map((o) => [`id:${o.typeId}\u0000${lower(o.title)}`, o.id]));
  const claimed = new Set<string>();
  const days = new Map<string, number>();
  return heads.map((h, i) => {
    const sameDayAs = h.daily ? days.get(h.title) : undefined;
    if (h.daily && sameDayAs === undefined) days.set(h.title, i);
    const exportedId = typeof h.data['annoto-id'] === 'string' && UUID.test(h.data['annoto-id']) ? h.data['annoto-id'].toLowerCase() : null;
    const duplicateOf = (exportedId && existing.has(exportedId) ? exportedId : null)
      ?? (types.get(h.typeKey)?.existingId ? byTypeTitle.get(`${h.typeKey}\u0000${lower(h.title)}`) ?? null : null);
    const wanted = exportedId ?? (h.daily ? dailyObjectId(h.title) : null);
    const id = wanted && !existing.has(wanted) && !claimed.has(wanted) ? wanted : newId();
    claimed.add(id);
    const created = typeof h.data.created === 'string' ? new Date(h.data.created) : null;
    return {
      path: h.path, title: h.title, type: h.typeKey, daily: h.daily, id, duplicateOf, ...(sameDayAs !== undefined ? { sameDayAs } : {}),
      createdAt: created && !Number.isNaN(created.getTime()) ? created.toISOString() : null,
      inbox: h.data.inbox === true, tags: [], properties: {}, doc: null,
    };
  });
}

type FoundNote = { ref: string; title: string };

/**
 * Finds the note a link names, as Obsidian does: a path (from the linking note's folder, then from the top), a file
 * name (the nearest when two share it), a title or an alias; then an object already in Annoto by its title.
 */
function noteFinder(heads: Head[], objects: ImportWorkspace['objects']) {
  const byPath = new Map<string, number>();
  const byName = new Map<string, number[]>();
  const byTitle = new Map<string, number[]>();
  const push = (map: Map<string, number[]>, key: string, i: number) => map.set(key, [...(map.get(key) ?? []), i]);
  heads.forEach((h, i) => {
    byPath.set(lower(h.path.replace(NOTE_FILE, '')), i);
    push(byName, lower(stemOf(h.path)), i);
    push(byTitle, lower(h.title), i);
    h.aliases.forEach((a) => push(byTitle, lower(a), i));
  });
  const existing = new Map<string, AnnotoObject['id'] | undefined>();
  for (const o of objects) if (!existing.has(lower(o.title))) existing.set(lower(o.title), o.id);
  const titleOf = new Map(objects.map((o) => [o.id, o.title]));

  const nearest = (candidates: number[] | undefined, fromDir: string): number | undefined =>
    candidates && [...candidates].sort((a, b) => Number(dirOf(heads[b].path) === fromDir) - Number(dirOf(heads[a].path) === fromDir)
      || heads[a].path.split('/').length - heads[b].path.split('/').length)[0];

  return (target: string, fromDir: string): FoundNote | null => {
    const name = target.replace(/[#^].*$/, '').replace(NOTE_FILE, '').trim();
    if (!name) return null;
    const relative = joinPath(fromDir, name);
    const top = joinPath('', name);
    const i = (relative !== null ? byPath.get(lower(relative)) : undefined)
      ?? (top !== null ? byPath.get(lower(top)) : undefined)
      ?? (name.includes('/') ? undefined : nearest(byName.get(lower(name)), fromDir))
      ?? nearest(byTitle.get(lower(name)), fromDir);
    if (i !== undefined) return { ref: `${NOTE_REF}${i}`, title: heads[i].title };
    const id = existing.get(lower(baseName(name)));
    return id ? { ref: id, title: titleOf.get(id) ?? name } : null;
  };
}

/** Finds a file a note shows: from the note's folder, from the top, then by its name alone (Obsidian's shortest path). */
function fileResolver(source: ImportSource) {
  const sizes = new Map(source.files.map((f) => [f.path, f.size]));
  const byName = new Map<string, string[]>();
  for (const f of source.files) byName.set(lower(baseName(f.path)), [...(byName.get(lower(baseName(f.path))) ?? []), f.path]);
  return (src: string, fromDir: string): { path: string; size: number } | null => {
    const relative = joinPath(fromDir, src);
    // One note chosen: nothing was listed, so the file is looked for where the note says.
    if (source.single) return relative ? { path: relative, size: 0 } : null;
    for (const path of [relative, joinPath('', src)]) if (path && sizes.has(path)) return { path, size: sizes.get(path)! };
    const named = byName.get(lower(baseName(src)));
    return named?.length ? { path: named[0], size: sizes.get(named[0])! } : null;
  };
}

interface BodyDeps {
  findNote: ReturnType<typeof noteFinder>;
  fileFinder: ReturnType<typeof fileResolver>;
  files: Map<string, string>;
  warn: (kind: WarningKind, detail?: string) => void;
  addTag: (name: string) => void;
}

/** How a note's body resolves its links, files and tags. */
/** A link to a note found by name; text other than its title is kept as the link's own text (an alias). */
function linkTo(found: { ref: string; title: string }, text: string | null): ProseMirrorJSON {
  return wikilinkNodeJSON(found.ref, found.title, text && text !== found.title ? text : null);
}

function bodyContext(h: Head, { findNote, fileFinder, files, warn, addTag }: BodyDeps): MarkdownReadContext {
  const fromDir = dirOf(h.path);
  const fileNode = (src: string, alt: string): ProseMirrorJSON | null => {
    const media = mediaOf(src);
    if (!media) { warn('otherFile', src); return null; }
    const found = fileFinder(src, fromDir);
    if (!found || found.size > MAX_ATTACHMENT_BYTES) { warn('missingFile', src); return null; }
    files.set(found.path, media.mime);
    const attrs = { attachmentId: `${FILE_REF}${found.path}`, title: media.node === 'image' ? '' : alt, caption: '' };
    return { type: media.node, attrs: media.node === 'image' ? { ...attrs, alt } : attrs };
  };
  return {
    lineBreaks: true,
    tag: addTag,
    file: fileNode,
    wikilink(target, alias, embed) {
      if (isFileTarget(target)) {
        if (embed) return fileNode(target.replace(/[#|].*$/, ''), alias ?? '');
        warn('otherFile', target);
        return null;
      }
      const found = findNote(target, fromDir);
      if (!found) {
        if (target.replace(/[#^].*$/, '').trim()) warn('missingLink', target);
        return null;
      }
      return embed
        ? { type: 'objectEmbed', attrs: { objectId: found.ref } }
        : linkTo(found, alias);
    },
    relativeLink(path, label) {
      if (extOf(path) && !NOTE_FILE.test(path)) { warn('otherFile', path); return null; }
      const found = findNote(path, fromDir);
      if (!found) { warn('missingLink', path); return null; }
      return linkTo(found, label);
    },
  };
}

/** A note that opens with its own title as a heading (`# Garden shed`) shows it once: Annoto shows the title already. */
function withoutTitleHeading(blocks: ProseMirrorJSON[], title: string): ProseMirrorJSON[] {
  const [first, ...rest] = blocks;
  const text = (n: ProseMirrorJSON): string => n.text ?? (n.content ?? []).map(text).join('');
  return first?.type === 'heading' && first.attrs?.level === 1 && lower(text(first).trim()) === lower(title) ? rest : blocks;
}

/** A Page or a day can't hold properties: they open its text as a list, `key: value`, so nothing is lost. */
function listedProperties(h: Head, ctx: MarkdownReadContext, warn: (kind: WarningKind, detail?: string) => void): ProseMirrorJSON[] {
  const entries = propertyEntries(h.data);
  if (!entries.length) return [];
  warn('propertyList');
  return parseMarkdown(entries.map(([key, v]) => `- ${key}: ${asText(v)}`).join('\n'), { ...ctx, lineBreaks: false });
}

/** Each type's property for each front matter key: the one it has by that name, or a new one of the inferred kind. */
function planProperties(heads: Head[], types: Map<string, PlannedType>): Map<string, Map<string, PropertyDef>> {
  const values = new Map<string, Map<string, FrontMatterValue[]>>();
  for (const h of heads) {
    const keys = values.get(h.typeKey) ?? new Map<string, FrontMatterValue[]>();
    values.set(h.typeKey, keys);
    for (const [key, v] of propertyEntries(h.data)) keys.set(key, [...(keys.get(key) ?? []), v]);
  }
  const defs = new Map<string, Map<string, PropertyDef>>();
  for (const [typeKey, keys] of values) {
    const type = types.get(typeKey)!;
    if (type.builtin) continue;
    const byName = new Map(type.properties.map((d) => [lower(d.name), d]));
    const added: PropertyDef[] = [];
    for (const [key, vs] of keys) {
      if (byName.has(lower(key))) continue;
      const def: PropertyDef = { id: newId(), name: key.trim(), ...inferKind(vs) };
      byName.set(lower(key), def);
      added.push(def);
    }
    types.set(typeKey, { ...type, properties: [...type.properties, ...added] });
    defs.set(typeKey, byName);
  }
  return defs;
}

/** A note's front matter as values of its type's properties. A value that doesn't fit goes to a `<name> (text)` property. */
function noteProperties(
  h: Head, defs: Map<string, Map<string, PropertyDef>>, types: Map<string, PlannedType>,
  findNote: ReturnType<typeof noteFinder>, warn: (kind: WarningKind, detail?: string) => void,
): Record<string, unknown> {
  const byName = defs.get(h.typeKey);
  const out: Record<string, unknown> = {};
  if (!byName) return out;
  const resolve = (name: string) => {
    const found = findNote(name, dirOf(h.path));
    if (!found) warn('missingLink', name);
    return found?.ref ?? null;
  };
  for (const [key, v] of propertyEntries(h.data)) {
    const def = byName.get(lower(key));
    if (!def) continue;
    let value = convertValue(def, v, resolve);
    let target = def;
    if (value === undefined) {
      target = textDef(h.typeKey, `${def.name} (text)`, byName, types);
      value = convertValue(target, v, resolve);
      warn('propertyText', def.name);
    }
    if (value === null || value === '' || (Array.isArray(value) && !value.length)) continue;
    if (target.kind === 'label' && !(target.choices ?? []).includes(String(value))) {
      target = addChoice(h.typeKey, target, String(value), byName, types);
    }
    out[target.id] = value;
  }
  return out;
}

function textDef(typeKey: string, name: string, byName: Map<string, PropertyDef>, types: Map<string, PlannedType>): PropertyDef {
  const known = byName.get(lower(name));
  if (known?.kind === 'text') return known;
  const def: PropertyDef = { id: newId(), name, kind: 'text' };
  byName.set(lower(name), def);
  const type = types.get(typeKey)!;
  types.set(typeKey, { ...type, properties: [...type.properties, def] });
  return def;
}

/** A label value the property doesn't offer yet becomes one of its choices. */
function addChoice(typeKey: string, def: PropertyDef, choice: string, byName: Map<string, PropertyDef>, types: Map<string, PlannedType>): PropertyDef {
  const next = { ...def, choices: [...(def.choices ?? []), choice] };
  byName.set(lower(def.name), next);
  const type = types.get(typeKey)!;
  types.set(typeKey, { ...type, properties: type.properties.map((d) => (d.id === def.id ? next : d)) });
  return next;
}
