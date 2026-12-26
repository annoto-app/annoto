import { useEffect } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { TAG_UNDO_MS, type TagUndo } from '../../stores/tagUndo';
import { dismissToast, showToast } from '../toast/toastStore';

function said(undo: TagUndo): string {
  if (undo.kind === 'rename') return `Renamed to #${undo.to}`;
  if (undo.kind === 'merge') return `Merged #${undo.source.name} into #${undo.target.name}`;
  const n = undo.objects.length;
  return `Deleted #${undo.tag.name}${n ? ` from ${n} ${n === 1 ? 'object' : 'objects'}` : ''}`;
}

/** "Renamed to #x · Undo" after a tag rename, merge or delete, while the store still offers the Undo. Lives in the app's
 *  shell: a deleted tag's page is gone when it shows. Renders nothing itself. */
export function TagUndoToast(): null {
  const undo = useWorkspaceSelector((s) => s.tagUndo);
  const undoTagChange = useWorkspaceSelector((s) => s.undoTagChange);
  const { openTarget } = useNav();

  useEffect(() => {
    if (!undo) return;
    const id = showToast({
      key: 'tag-undo',
      tone: 'done',
      text: said(undo),
      duration: TAG_UNDO_MS,
      action: { label: 'Undo', run: () => void undoTagChange().then((tagId) => tagId && openTarget({ kind: 'tag', tagId })) },
    });
    // Undone or expired (tagUndo cleared): nothing left to undo.
    return () => dismissToast(id);
  }, [undo, undoTagChange, openTarget]);

  return null;
}
