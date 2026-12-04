import type { ReactElement } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { Check } from '../../lib/icons/ui';

/** "Renamed to #x · Undo" after a tag rename or merge, while the store still offers the Undo (#11). */
export function TagUndoToast(): ReactElement | null {
  const undo = useWorkspaceSelector((s) => s.tagUndo);
  const undoTagChange = useWorkspaceSelector((s) => s.undoTagChange);
  const { openTarget } = useNav();
  if (!undo) return null;
  const message = undo.kind === 'rename' ? `Renamed to #${undo.to}` : `Merged #${undo.source.name} into #${undo.target.name}`;
  return (
    // Same toast as the Inbox's Undo.
    <div className="ibx-toast" role="status">
      <Check size={15} aria-hidden="true" />
      <span>{message}</span>
      <button
        className="ibx-toast__undo"
        type="button"
        onClick={() => void undoTagChange().then((tagId) => tagId && openTarget({ kind: 'tag', tagId }))}
      >
        Undo
      </button>
    </div>
  );
}
