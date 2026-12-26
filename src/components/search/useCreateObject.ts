import { useCallback, useMemo } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav, useLayout } from '../../stores/NavContext';
import type { ObjectType } from '../../types/domain';
import { focusOnOpen } from '../../lib/editor/focusOnOpen';

export type OpenMode = 'replace' | 'new-tab';

type Create = (typeId: string, title: string, mode: OpenMode, templateId?: string | null) => Promise<void>;

/** Every "new object" entry point goes through here: create (titled when a title is known; from a template —
 *  undefined = the type's default, null = blank), then open it. */
export function useCreateObject(): { types: ObjectType[]; create: Create } {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const createObject = useWorkspaceSelector((s) => s.createObject);
  const { openTarget } = useNav();
  const { openInNewTab } = useLayout();
  // Daily notes are made by the calendar, never by hand.
  const types = useMemo(() => objectTypes.filter((t) => t.id !== dailyNoteTypeId), [objectTypes, dailyNoteTypeId]);
  const create = useCallback<Create>(async (typeId, title, mode, templateId) => {
    const id = await createObject(typeId, title.trim() || undefined, templateId);
    if (!id) return; // the store reports the failure in its error banner
    // Untitled, the title takes the caret (TitleField); titled, the text does.
    if (title.trim()) focusOnOpen(id);
    const target = { kind: 'object' as const, objectId: id };
    if (mode === 'new-tab') openInNewTab(target);
    else openTarget(target);
  }, [createObject, openTarget, openInNewTab]);
  return { types, create };
}
