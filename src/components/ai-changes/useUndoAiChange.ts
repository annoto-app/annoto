import { useCallback } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { AiChange } from '../../lib/db/AiChangeRepo';
import { openVersionHistory } from '../history/historyStore';
import { showToast } from '../toast/toastStore';

/** Who a change is by, as the rest of the interface names it. */
export const aiName = (change: AiChange): string => change.client ?? 'Your AI';

/** Takes a change back. The page and the list show that it worked; a toast says when it did not. */
export function useUndoAiChange(): (change: AiChange) => Promise<void> {
  const undoAiChange = useWorkspaceSelector((s) => s.undoAiChange);
  return useCallback(async (change) => {
    try {
      const result = await undoAiChange(change.id);
      if (result === 'overlap') {
        showToast({
          key: 'ai-undo',
          text: 'You edited the same lines since, so nothing was undone',
          duration: null,
          action: { label: 'Version history', run: () => openVersionHistory(change.objectId) },
        });
      } else if (result === 'gone') showToast({ key: 'ai-undo', text: 'That page is no longer here' });
    } catch (e) {
      showToast({ key: 'ai-undo', tone: 'error', text: `Not undone: ${e instanceof Error ? e.message : String(e)}`, duration: null });
    }
  }, [undoAiChange]);
}
