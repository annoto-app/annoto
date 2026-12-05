// The Inbox's Undo: puts a triaged capture back as it was. Kept out of useWorkspaceStore.ts, which spreads it in.
import type { Repos } from '../lib/db/index';
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../types/domain';
import { extractLinkEdges } from '../lib/editor/wikilink';
import { extractRelations } from '../lib/types/objectRelations';

export interface InboxUndo {
  /** Puts a capture back in the Inbox with the type and property values `before` holds. With `linkedTo`, also takes
   *  out of that note the link to it that filing added. */
  inboxRestore(before: AnnotoObject, linkedTo?: string): Promise<void>;
}

interface StoreSlice {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  loadInbox(): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  set: (fn: (s: StoreSlice) => Partial<StoreSlice>) => void;
  guard: (fn: () => Promise<void>) => Promise<void>;
  reindexObject: (id: string) => Promise<void>;
  bumpDocReplaced: (ids: string[]) => void;
}

/** Is `node` the paragraph inboxLinkTo appends: one link to `captureId` and nothing else? */
function isFilingLink(node: ProseMirrorJSON, captureId: string): boolean {
  const only = node.type === 'paragraph' && node.content?.length === 1 ? node.content[0] : undefined;
  return only?.type === 'wikilink' && only.attrs?.targetId === captureId;
}

/** `doc` without the last filing link to `captureId`; null when it has none (the person removed it already). */
export function withoutFilingLink(doc: ProseMirrorJSON, captureId: string): ProseMirrorJSON | null {
  const content = doc.content ?? [];
  const at = content.findLastIndex((n) => isFilingLink(n, captureId));
  if (at < 0) return null;
  return { ...doc, content: content.filter((_, i) => i !== at) };
}

export function inboxUndo({ repos, get, set, guard, reindexObject, bumpDocReplaced }: Deps): InboxUndo {
  async function unlink(targetId: string, captureId: string): Promise<void> {
    const doc = await repos.objectDocs.get(targetId);
    const next = doc && withoutFilingLink(doc, captureId);
    if (!next) return;
    await repos.objectDocs.save(targetId, next);
    await repos.links.syncForObject(targetId, extractLinkEdges(next));
    await reindexObject(targetId);
    bumpDocReplaced([targetId]);
  }

  return {
    inboxRestore: (before, linkedTo) =>
      guard(async () => {
        if (!get().objects.some((o) => o.id === before.id)) return; // deleted since
        // A type deleted since leaves the capture in the one it was filed as.
        const type = get().objectTypes.find((t) => t.id === before.typeId);
        if (type) {
          await repos.objects.update(before.id, { typeId: before.typeId, properties: before.properties ?? {}, inbox: true });
          await repos.relations.syncForObject({ sourceObjectId: before.id, edges: extractRelations(type.properties, before.properties) });
        } else {
          await repos.objects.update(before.id, { inbox: true });
        }
        const objects = await repos.objects.findAll();
        set(() => ({ objects }));
        await reindexObject(before.id);
        if (linkedTo) await unlink(linkedTo, before.id);
        await get().loadInbox();
      }),
  };
}
