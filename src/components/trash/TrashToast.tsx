import { useEffect } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { objectLabel } from '../../lib/objectLabel';
import { dismissToast, showToast } from '../toast/toastStore';

/** How long the Undo stays offered after a delete. */
export const UNDO_MS = 6000;

/** After any delete (sidebar, the object's menu): one toast saying where it went, with Undo. Renders nothing itself. */
export function TrashToast(): null {
  const last = useWorkspaceSelector((s) => s.lastTrashed);
  const restoreObject = useWorkspaceSelector((s) => s.restoreObject);

  useEffect(() => {
    if (!last) return;
    const id = showToast({
      key: 'trash',
      text: `Moved “${objectLabel(last.title)}” to Trash`,
      duration: UNDO_MS,
      action: { label: 'Undo', run: () => void restoreObject(last.id) },
    });
    // Restored (lastTrashed cleared) or deleted for good: the Undo has nothing left to undo.
    return () => dismissToast(id);
  }, [last, restoreObject]);

  return null;
}
