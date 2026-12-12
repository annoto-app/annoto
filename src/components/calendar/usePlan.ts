import { useCallback, useMemo, useRef, useState } from 'react';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { todoDueIn } from '../../lib/editor/doc';
import type { TodoDue } from '../../lib/editor/repeatTodo';
import { formatTimeRange, timeAt } from '../../lib/tasks/time';
import type { TaskItem } from '../../lib/tasks/types';
import { dayWords, type Slot } from '../../lib/plan/grid';
import { runToastAction, showToast, undoKeyHint, useToasts } from '../toast/toastStore';

const TOAST_KEY = 'plan';

/** How a change reads in its toast. */
export type PlanVerb = 'Planned' | 'Moved' | 'Resized';

interface Pending { token: number; patch: Pick<TaskItem, 'date' | 'time' | 'duration'> }

/** A change on screen: its to-do, where it was before (once read), and its toast once shown. */
interface Change { taskId: string; before: Promise<TodoDue | null>; toast: string | null }

/** The open to-dos with no time, the ones to plan: late first (oldest first), then by day, undated last. */
export function toPlan(tasks: TaskItem[]): TaskItem[] {
  return tasks
    .filter((t) => t.kind === 'todo' && t.state !== 'done' && !t.time)
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
}

const showing = (id: string | undefined) => !!id && useToasts.getState().toasts.some((t) => t.id === id);

/**
 * The Plan's to-dos and what can be done to them: place one on a day at a time, move or resize it, take it off the
 * day, tick it. Each change shows at once, is written to the to-do's note in the background (one write at a time),
 * and its toast offers Undo; a failed write puts it back and says so. Arrow steps on one to-do undo together.
 */
export function usePlan(today: string) {
  const store = useWorkspaceStoreApi();
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(new Map());
  const token = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The last change and where its to-do was before it: what Undo (and ⌘Z) puts back.
  const last = useRef<Change | null>(null);

  const shown = useMemo(
    () => (pending.size === 0 ? tasks : tasks.map((t) => {
      const p = pending.get(t.taskId);
      return p ? { ...t, ...p.patch } : t;
    })),
    [tasks, pending],
  );

  /** Writes `due` after the writes before it; resolves to where the to-do was, or null when the write failed. */
  const write = useCallback((task: TaskItem, due: TodoDue): Promise<TodoDue | null> => {
    const mine = ++token.current;
    const patch = { date: due.date, time: due.time ?? null, duration: due.duration ?? null };
    setPending((p) => new Map(p).set(task.taskId, { token: mine, patch }));
    const run = queue.current.then(async () => {
      const st = store.getState();
      const before = todoDueIn(await st.getDoc(task.objectId), task.taskId);
      await st.setTodoDue(task.taskId, due);
      return store.getState().error || !before ? null : before;
    });
    queue.current = run.catch(() => null);
    const done = () => setPending((p) => {
      if (p.get(task.taskId)?.token !== mine) return p;
      const next = new Map(p);
      next.delete(task.taskId);
      return next;
    });
    return run.then((before) => { done(); return before; }, () => { done(); return null; });
  }, [store]);

  const fail = useCallback(() => {
    last.current = null;
    showToast({ key: TOAST_KEY, tone: 'error', text: "Couldn't change it. Try again." });
  }, []);

  const change = useCallback(async (task: TaskItem, due: TodoDue, text: string) => {
    const prev = last.current;
    // Steps on the same to-do while its toast (or its write) is still there undo together, to where it was first.
    const chained = prev?.taskId === task.taskId && (prev.toast === null || showing(prev.toast));
    const result = write(task, due);
    const entry: Change = { taskId: task.taskId, before: chained && prev ? prev.before : result, toast: null };
    last.current = entry;
    const [ok, putBack] = await Promise.all([result, entry.before]);
    if (!ok || !putBack) return fail();
    if (last.current !== entry) return; // a later change shows its own toast
    const toast = showToast({
      key: TOAST_KEY,
      tone: 'done',
      text,
      action: {
        label: 'Undo',
        hint: undoKeyHint(),
        run: () => {
          last.current = null;
          void write(task, putBack).then((back) => { if (!back) fail(); });
        },
      },
    });
    last.current = { ...entry, toast };
  }, [write, fail]);

  /** Puts `task` at `slot`: planned from the list, moved, or resized. */
  const place = useCallback((task: TaskItem, slot: Slot, verb: PlanVerb) => {
    const when = `${dayWords(slot.day, today)}, ${formatTimeRange(timeAt(slot.start), slot.duration)}`;
    return change(task, { date: slot.day, time: timeAt(slot.start), duration: slot.duration }, `${verb}: ${when}`);
  }, [change, today]);

  /** Takes `task`'s time off: it goes back to the list, on its day. */
  const unplan = useCallback((task: TaskItem) => change(task, { date: task.date, time: null }, 'Back on the list'), [change]);

  const tick = useCallback((task: TaskItem) => store.getState().setTaskState(task.taskId, task.state === 'done' ? 'open' : 'done'), [store]);

  /** Undoes the last change while its toast shows; says whether it did. */
  const undo = useCallback(() => (last.current?.toast ? runToastAction(last.current.toast) : false), []);

  return { tasks: shown, place, unplan, tick, undo };
}
