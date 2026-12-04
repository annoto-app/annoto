import { useCallback } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { tagRows, type TagRow } from '../../lib/tags/suggest';

/** The tag menu's rows for what was typed, leaving out the tags `objectId` already has. */
export function useTagRows(objectId: string | null): (typed: string) => TagRow[] {
  const tags = useWorkspaceSelector((s) => s.tags);
  const membership = useWorkspaceSelector((s) => s.tagMembership);
  return useCallback(
    (typed: string) => {
      const own = new Set(objectId ? membership.get(objectId) ?? [] : []);
      return tagRows(tags, membership, typed, new Set(tags.filter((t) => own.has(t.name)).map((t) => t.id)));
    },
    [tags, membership, objectId],
  );
}
