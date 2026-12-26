import { useMemo } from 'react';
import { addDays, shortDate } from '../../lib/date/day';
import { revealTodo } from '../../lib/editor/revealTodo';
import { resolveTaskDef } from '../../lib/tasks/statusLabel';
import type { TaskItem } from '../../lib/tasks/types';
import { getValue } from '../../lib/types/propertyValues';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { keepRowFocus } from './rowFocus';
import { undoToast } from './undoToast';

/** What the person can do with a to-do on the Home, by click or key: each says what it did and can be undone. */
export interface TodoActions {
  /** The box: to do, doing, done, as everywhere. */
  cycle(task: TaskItem): Promise<void>;
  done(task: TaskItem): Promise<void>;
  /** Due on `date` instead. */
  moveTo(task: TaskItem, date: string): Promise<void>;
  /** The same for several at once, with one Undo. */
  moveAll(tasks: TaskItem[], date: string): Promise<void>;
  /** Its note, at the to-do; a Task object opens itself. */
  open(task: TaskItem): void;
}

export function useTodoActions(today: string): TodoActions {
  const ws = useWorkspaceStoreApi();
  const { openTarget } = useNav();
  return useMemo(() => {
    /** Puts the task back in the state it has now. A Task object gets its own value back: a status like Blocked reads
     *  as "to do", and writing that state would change it. */
    const restore = (task: TaskItem): (() => Promise<void>) => {
      const st = ws.getState();
      const object = task.kind === 'object' ? st.objects.find((o) => o.id === task.objectId) : undefined;
      const def = object && resolveTaskDef(st.objectTypes.find((t) => t.id === object.typeId)?.properties ?? [])?.def;
      if (!object || !def) return () => ws.getState().setTaskState(task.taskId, task.state);
      const value = getValue(object.properties, def.id) ?? null;
      return async () => {
        await ws.getState().setPropertyValue(object.id, def.id, value);
        await ws.getState().loadTasks();
      };
    };
    /** Runs a change of state; when it leaves the task done, says so with Undo. */
    const change = (task: TaskItem, run: () => Promise<void>) => {
      const undo = restore(task);
      return keepRowFocus(async () => {
        await run();
        // Not done: only started, or the change failed, and the workspace says why.
        if (ws.getState().tasks.find((t) => t.taskId === task.taskId)?.state === 'done') undoToast(`${task.text} · done`, () => void undo());
      });
    };
    const move = (tasks: TaskItem[], date: string, what: string) => keepRowFocus(async () => {
      const back = await ws.getState().setTaskDue(tasks.map((t) => ({ taskId: t.taskId, date })));
      if (back.length === 0) return;
      const day = date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : shortDate(date);
      undoToast(`${what} · moved to ${day}`, () => void ws.getState().setTaskDue(back));
    });
    return {
      cycle: (task) => change(task, () => ws.getState().cycleTodo(task.taskId)),
      done: (task) => change(task, () => ws.getState().setTaskState(task.taskId, 'done')),
      moveTo: (task, date) => move([task], date, task.text),
      moveAll: (tasks, date) => move(tasks, date, `${tasks.length} ${tasks.length === 1 ? 'to-do' : 'to-dos'}`),
      open: (task) => {
        openTarget({ kind: 'object', objectId: task.objectId });
        // The Daily's editor goes by its day, not its object.
        if (task.kind === 'todo') revealTodo(task.sourceTypeId === ws.getState().dailyNoteTypeId ? `day:${task.sourceTitle}` : task.objectId, task.taskId);
      },
    };
  }, [ws, openTarget, today]);
}
