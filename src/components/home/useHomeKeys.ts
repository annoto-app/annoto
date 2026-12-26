import { useEffect, type RefObject } from 'react';
import { useFeedStoreApi } from '../../stores/FeedContext';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { addDays, todayIso } from '../../lib/date/day';
import { comboOf } from '../../lib/keymap/keymap';
import { goToSection } from './goToSection';
import { replyFor, type Openers } from './reply';
import { keepRowFocus } from './rowFocus';
import { runHomeUndo } from './undoToast';
import type { TodoActions } from './useTodoActions';

/** A row the keys move between: a to-do in Today, a person in Waiting on you, a project in motion. */
const ROW = '[data-home-row]';
/** Where typing is text (or a menu's own keys): the Home's keys stay out. A to-do's box is no text field. */
const TYPING = 'input:not([type="checkbox"]), textarea, select, [contenteditable], .home-menu';

/**
 * Single keys on the Home, like the Inbox's: J and K (and the arrows, once on a row) move between
 * rows, Enter opens one, A types a new to-do. On a to-do or a person, E is Done, S puts it off until tomorrow and R
 * opens where it comes from (a reply, or the note). T is today: an ask goes in today's note, a late to-do is due
 * today. N marks an ask Not relevant. ⌘Z undoes the last of these while its Undo shows. Fixed keys, as the calendar's are.
 * Listens on window: in the desktop app (WebKit) a clicked button takes no focus.
 */
export function useHomeKeys(root: RefObject<HTMLElement | null>, open: Openers, todos: TodoActions): void {
  const feed = useFeedStoreApi();
  const ws = useWorkspaceStoreApi();
  useEffect(() => {
    const rows = () => [...(root.current?.querySelectorAll<HTMLElement>(ROW) ?? [])];
    /** What `combo` does to the row, or null when it means nothing there. */
    const actionFor = (row: HTMLElement, combo: string | null): (() => Promise<void> | void) | null => {
      const st = feed.getState();
      const today = todayIso();
      const task = row.dataset.task ? ws.getState().tasks.find((t) => t.taskId === row.dataset.task) : undefined;
      if (task) {
        switch (combo) {
          case 'KeyE': return () => todos.done(task);
          case 'KeyS': return () => todos.moveTo(task, addDays(today, 1));
          case 'KeyT': return task.date === today ? null : () => todos.moveTo(task, today);
          case 'KeyR': return () => todos.open(task);
          default: return null;
        }
      }
      const item = st.items.find((i) => i.id === row.dataset.ask);
      if (!item) return null;
      switch (combo) {
        case 'KeyE': return () => keepRowFocus(() => st.dismiss(item.id));
        case 'KeyS': return () => keepRowFocus(() => st.snooze(item.id));
        case 'KeyN': return () => keepRowFocus(() => st.mute(item.id, 'similar'));
        case 'KeyT': return () => keepRowFocus(() => st.toDaily(item.id));
        case 'KeyR': return replyFor(item, open);
        default: return null;
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (!root.current || (e.target as HTMLElement | null)?.closest?.(TYPING)) return;
      const combo = comboOf(e);
      if (combo === 'Mod+KeyZ') {
        if (runHomeUndo()) e.preventDefault();
        return;
      }
      if (combo === 'KeyA') {
        e.preventDefault();
        goToSection('today', '[data-home-add]');
        return;
      }
      const list = rows();
      const active = document.activeElement;
      // A to-do's box or buttons count as its row.
      const at = list.findIndex((r) => r === active || (r.dataset.task !== undefined && r.parentElement?.contains(active)));
      const step = combo === 'KeyJ' || (combo === 'ArrowDown' && at >= 0) ? 1 : combo === 'KeyK' || (combo === 'ArrowUp' && at >= 0) ? -1 : 0;
      if (step) {
        e.preventDefault();
        const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : Math.min(Math.max(at + step, 0), list.length - 1);
        list[next]?.focus();
        return;
      }
      const act = at >= 0 ? actionFor(list[at], combo) : null;
      if (!act) return;
      e.preventDefault();
      void act();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [root, feed, ws, open, todos]);
}
