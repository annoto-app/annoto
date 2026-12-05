// Unlinked mentions: other notes that name an object in plain text, and the one-click Link.
// Kept out of useWorkspaceStore.ts, which spreads them in; they reach the store through `get`.
import type { Repos } from '../lib/db/index';
import type { AnnotoObject, ProseMirrorJSON } from '../types/domain';
import { findMentions, linkMention, type UnlinkedMention } from '../lib/editor/mentions';

/** The notes searched at most for one object's mentions. ponytail: a title in more notes than this shows the
 *  best-ranked ones only; page through the index if anyone has that many. */
const MAX_NOTES = 100;

export interface MentionSource {
  sourceObjectId: string;
  mentions: UnlinkedMention[];
}

export interface MentionActions {
  /** Other notes that mention the object's title as plain text, by note title. */
  getUnlinkedMentions(objectId: string): Promise<MentionSource[]>;
  /** Turns the `occurrence`-th plain mention of the object in `sourceId` into a link to it. */
  linkMention(sourceId: string, objectId: string, occurrence: number): Promise<void>;
}

interface StoreSlice {
  objects: AnnotoObject[];
  saveDoc(objectId: string, doc: ProseMirrorJSON): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  guard: (fn: () => Promise<void>) => Promise<void>;
  /** Reloads an open editor of these objects onto their new doc. */
  bumpDocReplaced: (ids: string[]) => void;
}

export function mentionActions({ repos, get, guard, bumpDocReplaced }: Deps): MentionActions {
  return {
    async getUnlinkedMentions(objectId) {
      const title = get().objects.find((o) => o.id === objectId)?.title.trim();
      if (!title) return [];
      // The search index finds the few notes holding the words; their docs say which are real, plain mentions.
      const ids = await repos.search.mentioning(title, objectId, MAX_NOTES);
      const byId = new Map(get().objects.map((o) => [o.id, o]));
      return (await repos.objectDocs.getMany(ids))
        .filter((d) => byId.has(d.objectId)) // a deleted note can linger in the index
        .map((d) => ({ sourceObjectId: d.objectId, mentions: findMentions(d.doc, title) }))
        .filter((s) => s.mentions.length > 0)
        .sort((a, b) => byId.get(a.sourceObjectId)!.title.localeCompare(byId.get(b.sourceObjectId)!.title));
    },

    linkMention: (sourceId, objectId, occurrence) =>
      guard(async () => {
        const target = get().objects.find((o) => o.id === objectId);
        const doc = await repos.objectDocs.get(sourceId);
        if (!target || !doc) return;
        const next = linkMention(doc, target.title.trim(), occurrence, { id: target.id, label: target.title });
        if (!next) return; // that mention changed since it was listed: the refreshed list shows what is there now
        await get().saveDoc(sourceId, next);
        bumpDocReplaced([sourceId]);
      }),
  };
}
