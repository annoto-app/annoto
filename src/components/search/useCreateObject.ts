import { useCallback, useMemo } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav, useLayout } from '../../stores/NavContext';
import type { ObjectType } from '../../types/domain';

export type OpenMode = 'replace' | 'new-tab';

/** Every "new object" entry point goes through here: create (titled when a title is known), then open it. */
export function useCreateObject(): { types: ObjectType[]; create: (typeId: string, title: string, mode: OpenMode) => Promise<void> } {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const createObject = useWorkspaceSelector((s) => s.createObject);
  const { openTarget } = useNav();
  const { openInNewTab } = useLayout();
  // Daily notes are made by the calendar, never by hand.
  const types = useMemo(() => objectTypes.filter((t) => t.id !== dailyNoteTypeId), [objectTypes, dailyNoteTypeId]);
  const create = useCallback(async (typeId: string, title: string, mode: OpenMode) => {
    const id = await createObject(typeId, title.trim() || undefined);
    if (!id) return; // the store reports the failure in its error banner
    const target = { kind: 'object' as const, objectId: id };
    if (mode === 'new-tab') openInNewTab(target);
    else openTarget(target);
  }, [createObject, openTarget, openInNewTab]);
  return { types, create };
}
