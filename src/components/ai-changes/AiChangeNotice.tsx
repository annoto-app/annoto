import { useEffect, useRef } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { AiAction } from '../../lib/db/AiChangeRepo';
import { targetKey } from '../../lib/nav/target';
import { dismissToast, showToast } from '../toast/toastStore';
import { aiName, useUndoAiChange } from './useUndoAiChange';

const HERE: Record<AiAction, string> = {
  create: 'made this page',
  replace: 'rewrote this page',
  append: 'added to this page',
  details: 'changed this page’s details',
  add_todo: 'added a to-do here',
  edit_todo: 'changed a to-do here',
};

/**
 * When an AI client changes the page on screen, one toast says who did what, with Undo. A change anywhere else is quiet:
 * Settings › AI lists it. Several changes in a row share one toast, which leads to that list. Renders nothing itself.
 */
export function AiChangeNotice(): null {
  const store = useWorkspaceStoreApi();
  const { currentTarget, openTarget } = useNav();
  const undo = useUndoAiChange();
  // Read when a change comes, so moving to another page neither shows nor repeats one.
  const now = useRef({ currentTarget, openTarget, undo });
  useEffect(() => { now.current = { currentTarget, openTarget, undo }; });
  /** The toast on screen: the page it is about, and how many changes it counts. */
  const showing = useRef<{ toast: string; objectId: string; count: number } | null>(null);
  // "This page" means nothing on another one.
  const at = targetKey(currentTarget);
  useEffect(() => () => { if (showing.current) dismissToast(showing.current.toast); }, [at]);

  useEffect(() => store.subscribe((s, before) => {
    const change = s.lastAiChange;
    if (!change || change === before.lastAiChange) return;
    const target = now.current.currentTarget;
    const note = s.objects.find((o) => o.id === change.objectId);
    const onScreen = target.kind === 'object' ? target.objectId === change.objectId
      : target.kind === 'day' && note?.typeId === s.dailyNoteTypeId && note?.title === target.date;
    if (!onScreen) return;
    const count = showing.current?.objectId === change.objectId ? showing.current.count + 1 : 1;
    const toast = showToast({
      key: 'ai-change',
      text: count === 1 ? `${aiName(change)} ${HERE[change.action]}` : `${aiName(change)} made ${count} changes here`,
      action: count === 1
        ? { label: 'Undo', run: () => void now.current.undo(change) }
        : { label: 'See changes', run: () => now.current.openTarget({ kind: 'settings', section: 'ai' }) },
      // The person is in their AI's window: it waits here until they are back and have read it.
      ...(!document.hasFocus() && { duration: null }),
      onClose: () => { showing.current = null; },
    });
    showing.current = { toast, objectId: change.objectId, count };
  }), [store]);

  return null;
}
