import { useEffect, type RefObject } from 'react';
import { useFeedStoreApi } from '../../stores/FeedContext';
import { comboOf } from '../../lib/keymap/keymap';
import { replyFor, type Openers } from './reply';

/** A row the keys move between: a person in Waiting on you, a project in motion. */
const ROW = '[data-home-row]';

/**
 * Single keys on the Home, like the Inbox's: J and K (and the arrows, once on a row) move between
 * rows, Enter opens one. On a person, E is Done, S snoozes the ask until tomorrow, R replies (or opens the note a
 * promise came from), T puts the ask in
 * today's note and N marks it Not relevant; ⌘Z undoes Done, Snooze or Not relevant while its Undo shows. Fixed keys, as the calendar's are.
 * Listens on window: in the desktop app (WebKit) a clicked button takes no focus.
 */
export function useHomeKeys(root: RefObject<HTMLElement | null>, open: Openers): void {
  const feed = useFeedStoreApi();
  useEffect(() => {
    const rows = () => [...(root.current?.querySelectorAll<HTMLElement>(ROW) ?? [])];
    // After Done, Snooze or Today the row is gone: focus the one that took its place.
    const refocus = (at: number) => requestAnimationFrame(() => {
      const left = rows();
      left[Math.min(at, left.length - 1)]?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (!root.current || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable], .home-menu')) return;
      const combo = comboOf(e);
      const st = feed.getState();
      if (combo === 'Mod+KeyZ') {
        if (st.lastDone) { e.preventDefault(); void st.undoDone(); }
        return;
      }
      const list = rows();
      const at = list.findIndex((r) => r === document.activeElement);
      const step = combo === 'KeyJ' || (combo === 'ArrowDown' && at >= 0) ? 1 : combo === 'KeyK' || (combo === 'ArrowUp' && at >= 0) ? -1 : 0;
      if (step) {
        e.preventDefault();
        const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : Math.min(Math.max(at + step, 0), list.length - 1);
        list[next]?.focus();
        return;
      }
      const item = at >= 0 ? st.items.find((i) => i.id === list[at].dataset.ask) : undefined;
      if (!item) return;
      if (combo === 'KeyE') {
        e.preventDefault();
        void st.dismiss(item.id).then(() => refocus(at));
      } else if (combo === 'KeyS') {
        e.preventDefault();
        void st.snooze(item.id).then(() => refocus(at));
      } else if (combo === 'KeyN') {
        e.preventDefault();
        void st.mute(item.id, 'similar').then(() => refocus(at));
      } else if (combo === 'KeyT') {
        e.preventDefault();
        void st.toDaily(item.id).then(() => refocus(at));
      } else if (combo === 'KeyR') {
        const reply = replyFor(item, open);
        if (!reply) return;
        e.preventDefault();
        reply();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [root, feed, open]);
}
