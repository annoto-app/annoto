import { useEffect } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { TAG_UNDO_MS } from '../../stores/tagUndo';
import { dismissToast, showToast } from '../toast/toastStore';

/** "Renamed to #x · Undo" after a tag rename or merge, while the store still offers the Undo (#11). Renders nothing itself. */
export function TagUndoToast(): null {
  const undo = useWorkspaceSelector((s) => s.tagUndo);
  const undoTagChange = useWorkspaceSelector((s) => s.undoTagChange);
  const { openTarget } = useNav();

  useEffect(() => {
    if (!undo) return;
    const id = showToast({
      key: 'tag-undo',
      tone: 'done',
      text: undo.kind === 'rename' ? `Renamed to #${undo.to}` : `Merged #${undo.source.name} into #${undo.target.name}`,
      duration: TAG_UNDO_MS,
      action: { label: 'Undo', run: () => void undoTagChange().then((tagId) => tagId && openTarget({ kind: 'tag', tagId })) },
    });
    // Undone or expired (tagUndo cleared): nothing left to undo.
    return () => dismissToast(id);
  }, [undo, undoTagChange, openTarget]);

  return null;
}
