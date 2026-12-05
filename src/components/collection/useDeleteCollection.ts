import { useCallback } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { showToast } from '../toast/toastStore';

/**
 * Deletes a collection with the shared Undo toast, like Move to Trash for an object. A collection is
 * a saved filter: its objects stay, so it skips the Trash and Undo puts the def back with its id
 * (a `/` embed of it shows again). `onRestored` runs after Undo brings it back.
 */
export function useDeleteCollection(): (id: string, onRestored?: (id: string) => void) => Promise<void> {
  const deleteCollectionDef = useWorkspaceSelector((s) => s.deleteCollectionDef);
  const restoreCollectionDef = useWorkspaceSelector((s) => s.restoreCollectionDef);

  return useCallback(async (id, onRestored) => {
    const removed = await deleteCollectionDef(id);
    if (!removed) return; // nothing deleted (the store reports a failure)
    showToast({
      key: 'collection-delete',
      text: `Deleted “${removed.name || 'Untitled'}”`,
      action: {
        label: 'Undo',
        run: () => void restoreCollectionDef(removed).then((ok) => { if (ok) onRestored?.(removed.id); }),
      },
    });
  }, [deleteCollectionDef, restoreCollectionDef]);
}
