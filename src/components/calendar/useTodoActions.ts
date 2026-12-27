import { useMemo } from 'react';
import { revealTodo } from '../../lib/editor/reveal';
import { resolveTaskDef } from '../../lib/tasks/statusLabel';
import type { TaskItem } from '../../lib/tasks/types';
import { getValue } from '../../lib/types/propertyValues';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { undoToast } from '../home/undoToast';

/** What the person can do with a to-do in the Calendar: finishing it says so and can be undone. */
export interface TodoActions {
  /** The box: to do, doing, done, as everywhere. */
  cycle(task: TaskItem): Promise<void>;
  /** Its note, at the to-do; a Task object opens itself. */
  open(task: TaskItem): void;
}

export function useTodoActions(): TodoActions {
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
    return {
      cycle: async (task) => {
        const undo = restore(task);
        await ws.getState().cycleTodo(task.taskId);
        // Not done: only started, or the change failed, and the workspace says why.
        if (ws.getState().tasks.find((t) => t.taskId === task.taskId)?.state === 'done') undoToast(`${task.text} · done`, () => void undo());
      },
      open: (task) => {
        openTarget({ kind: 'object', objectId: task.objectId });
        // The Daily's editor goes by its day, not its object.
        if (task.kind === 'todo') revealTodo(task.sourceTypeId === ws.getState().dailyNoteTypeId ? `day:${task.sourceTitle}` : task.objectId, task.taskId);
      },
    };
  }, [ws, openTarget]);
}
