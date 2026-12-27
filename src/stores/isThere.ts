import type { ViewTarget } from '../lib/nav/target';
import type { WorkspaceStore } from './useWorkspaceStore';

type Held = Pick<ReturnType<WorkspaceStore['getState']>, 'objects' | 'tags' | 'collectionDefs'>;

/** Whether what a tab shows still exists: an object, a tag or a collection may be gone; a page or a day never is. */
export function isThere({ objects, tags, collectionDefs }: Held, target: ViewTarget): boolean {
  switch (target.kind) {
    case 'object': return objects.some((o) => o.id === target.objectId);
    case 'tag': return tags.some((t) => t.id === target.tagId);
    case 'collection': return collectionDefs.some((d) => d.id === target.collectionId);
    default: return true;
  }
}
