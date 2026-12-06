import { useCallback } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import { useListenSelector } from '../../stores/ListenContext';
import { useNav } from '../../stores/NavContext';
import { writingModelNotReady } from '../../hooks/useWritingModel';
import { findPromises, notePromiseText } from '../../lib/home/findPromises';
import { promiseNote } from '../../lib/home/promises';
import { objectLabel } from '../../lib/objectLabel';
import { showToast } from '../toast/toastStore';

const KEY = 'find-promises';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "Find promises in this note" (docs/home.md#promises-from-your-notes): the writing model on this computer reads the
 * note, and what it finds replaces that note's promises on the Home. A toast says it is looking, then what it found.
 * Null without the Home's feed.
 */
export function useFindPromises(): ((objectId: string) => Promise<void>) | null {
  const ws = useWorkspaceStoreApi();
  const feed = useOptionalFeedStore();
  const model = useListenSelector((s) => s.summaryModel);
  const { openTarget } = useNav();
  const find = useCallback(async (objectId: string) => {
    if (!feed) return;
    const notReady = writingModelNotReady(model, 'Finding promises');
    if (notReady) { showToast({ key: KEY, tone: 'error', text: notReady }); return; }
    const st = ws.getState();
    const note = promiseNote(st.objects, st.objectTypes, objectId);
    if (!note) return;
    const label = objectLabel(note.title);
    const text = notePromiseText(await st.getDoc(objectId));
    if (!text) { showToast({ key: KEY, tone: 'info', text: `“${label}” is empty` }); return; }
    showToast({ key: KEY, tone: 'info', text: `Looking for promises in “${label}”…`, duration: null });
    try {
      const found = await findPromises(text, note);
      // Those the person marked Not relevant stay off the Home, and out of the count.
      const shown = await feed.getState().proposePromises(note, found);
      const mine = shown.filter((p) => p.direction === 'mine').length;
      const theirs = shown.length - mine;
      const parts = [mine ? plural(mine, 'promise of yours', 'promises of yours') : '', theirs ? plural(theirs, 'promise to you', 'promises to you') : ''].filter(Boolean);
      showToast(shown.length
        ? { key: KEY, tone: 'done', text: `${parts.join(' and ')} on the Home`, action: { label: 'Open Home', run: () => openTarget({ kind: 'home' }) } }
        : { key: KEY, tone: 'info', text: found.length ? `Only promises you marked Not relevant in “${label}”` : `No promises in “${label}”` });
    } catch (e) {
      showToast({ key: KEY, tone: 'error', text: `Couldn't look for promises: ${e instanceof Error ? e.message : String(e)}` });
    }
  }, [ws, feed, model, openTarget]);
  return feed ? find : null;
}
