// Unlinked mentions: other notes that name an object in plain text, Link (one, a note's, or all) and Ignore.
// Kept out of useWorkspaceStore.ts, which spreads them in; they reach the store through `get`.
import type { Repos } from '../lib/db/index';
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../types/domain';
import { findMentions, linkMentions, mentionKey, type UnlinkedMention } from '../lib/editor/mentions';
import { getValue } from '../lib/types/propertyValues';

/** The notes searched at most for one object's mentions. ponytail: a title in more notes than this shows the
 *  best-ranked ones only; page through the index if anyone has that many. */
const MAX_NOTES = 100;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface MentionSource {
  sourceObjectId: string;
  mentions: UnlinkedMention[];
  /** Its best mention's confidence: the surest notes come first. */
  confidence: number;
}

/** Mentions to link: these occurrences in that note. */
export interface MentionPick {
  sourceId: string;
  occurrences: number[];
}

/** Sets an Ignore aside: one line (`snippet`, the row's words) or, with null, the whole note. */
export interface MentionIgnoreInput {
  sourceId: string;
  snippet: string | null;
}

export interface MentionActions {
  /** Other notes that mention the object's title as plain text and are not ignored: surest first, then newest. */
  getUnlinkedMentions(objectId: string): Promise<MentionSource[]>;
  /** Turns these mentions into links to the object, one save per note. Resolves to its undo, or null when nothing
   *  changed (the mentions moved since they were listed). */
  linkMentions(objectId: string, picks: MentionPick[]): Promise<(() => Promise<void>) | null>;
  /** Keeps a line, or a whole note, out of the object's Unlinked mentions, on this device. Resolves to its undo. */
  ignoreMention(objectId: string, ignore: MentionIgnoreInput): Promise<() => Promise<void>>;
}

interface StoreSlice {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  saveDoc(objectId: string, doc: ProseMirrorJSON): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  guard: (fn: () => Promise<void>) => Promise<void>;
  /** Reloads an open editor of these objects onto their new doc. */
  bumpDocReplaced: (ids: string[]) => void;
}

/** The day a note is about, for ordering: a daily note's date, a meeting's date (as its row shows it), else its last
 *  edit. Not any date property: a project's due date is not when it was written. */
function dayOf(obj: AnnotoObject, types: ObjectType[]): string {
  if (ISO_DAY.test(obj.title)) return obj.title;
  const type = types.find((t) => t.id === obj.typeId);
  const def = type?.name.trim().toLowerCase() === 'meeting' ? type.properties.find((p) => p.kind === 'date') : undefined;
  const on = def ? getValue(obj.properties, def.id) : undefined;
  return typeof on === 'string' && ISO_DAY.test(on) ? on : obj.updatedAt.slice(0, 10);
}

const same = (a: ProseMirrorJSON, b: ProseMirrorJSON): boolean => JSON.stringify(a) === JSON.stringify(b);

export function mentionActions({ repos, get, guard, bumpDocReplaced }: Deps): MentionActions {
  return {
    async getUnlinkedMentions(objectId) {
      const title = get().objects.find((o) => o.id === objectId)?.title.trim();
      if (!title) return [];
      // The search index finds the few notes holding the words; their docs say which are real, plain mentions.
      const [ids, ignores] = await Promise.all([repos.search.mentioning(title, objectId, MAX_NOTES), repos.mentionIgnores.forTarget(objectId)]);
      const wholeNote = new Set(ignores.filter((i) => i.snippet === '').map((i) => i.sourceId));
      const lines = new Set(ignores.filter((i) => i.snippet !== '').map((i) => `${i.sourceId}\u0000${i.snippet}`));
      const { objects, objectTypes } = get();
      const byId = new Map(objects.map((o) => [o.id, o]));
      const sources = (await repos.objectDocs.getMany(ids.filter((id) => !wholeNote.has(id))))
        .filter((d) => byId.has(d.objectId)) // a deleted note can linger in the index
        .map((d) => {
          const mentions = findMentions(d.doc, title).filter((m) => !lines.has(`${d.objectId}\u0000${mentionKey(m)}`));
          return { sourceObjectId: d.objectId, mentions, confidence: Math.max(0, ...mentions.map((m) => m.confidence)) };
        })
        .filter((s) => s.mentions.length > 0);
      const day = new Map(sources.map((s) => [s.sourceObjectId, dayOf(byId.get(s.sourceObjectId)!, objectTypes)]));
      return sources.sort((a, b) =>
        b.confidence - a.confidence
        || day.get(b.sourceObjectId)!.localeCompare(day.get(a.sourceObjectId)!)
        || byId.get(a.sourceObjectId)!.title.localeCompare(byId.get(b.sourceObjectId)!.title));
    },

    async linkMentions(objectId, picks) {
      const done: { sourceId: string; before: ProseMirrorJSON; after: ProseMirrorJSON }[] = [];
      await guard(async () => {
        const target = get().objects.find((o) => o.id === objectId);
        if (!target) return;
        for (const { sourceId, occurrences } of picks) {
          const doc = await repos.objectDocs.get(sourceId);
          const next = doc && linkMentions(doc, target.title.trim(), occurrences, { id: target.id, label: target.title });
          if (!doc || !next) continue; // those mentions changed since they were listed: the refreshed list shows what is there now
          await get().saveDoc(sourceId, next);
          done.push({ sourceId, before: doc, after: next });
        }
        if (done.length > 0) bumpDocReplaced(done.map((d) => d.sourceId));
      });
      if (done.length === 0) return null;
      // Undo puts each note back as it was, unless it was edited since: that edit wins and the link stays.
      return () => guard(async () => {
        const restored: string[] = [];
        for (const { sourceId, before, after } of done) {
          const now = await repos.objectDocs.get(sourceId);
          if (!now || !same(now, after)) continue;
          await get().saveDoc(sourceId, before);
          restored.push(sourceId);
        }
        if (restored.length > 0) bumpDocReplaced(restored);
      });
    },

    async ignoreMention(objectId, { sourceId, snippet }) {
      const row = { sourceId, snippet: snippet ?? '' };
      await repos.mentionIgnores.add(objectId, row);
      return () => repos.mentionIgnores.remove(objectId, row);
    },
  };
}
