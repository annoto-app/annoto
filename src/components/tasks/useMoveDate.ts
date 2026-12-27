import { addDays, shortDate, todayIso } from '../../lib/date/day';
import type { Row } from '../../lib/collections/types';
import { getValue } from '../../lib/types/propertyValues';
import type { TaskEdit } from '../../stores/taskBulkActions';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { undoToast } from '../home/undoToast';
import { showToast } from '../toast/toastStore';

/** A day as a toast says it. */
export function dayWord(date: string, today: string = todayIso()): string {
  return date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : shortDate(date);
}

/** What has the date: a to-do (or a task object) of the tasks index, or one object's date property. */
export type DateTarget = { taskId: string } | { objectId: string; defId: string };

/**
 * One date moved from where it is shown, with its Undo. A to-do keeps its time and its repeat rule
 * (setTodoDue). A date already so is not said; a failed write is.
 */
export function useMoveDate() {
  const ws = useWorkspaceStoreApi();

  async function editTask(edit: TaskEdit): Promise<TaskEdit[]> {
    const { back, failed } = await ws.getState().editTasks([edit]);
    if (failed) showToast({ key: 'date-failed', tone: 'error', duration: null, text: "The date couldn't be changed" });
    return back;
  }

  /** Resolves to what puts it back; null when nothing changed. */
  async function write(target: DateTarget, date: string | null): Promise<(() => Promise<unknown>) | null> {
    if ('taskId' in target) {
      const back = await editTask({ taskId: target.taskId, date });
      return back.length ? () => editTask(back[0]) : null;
    }
    const { objectId, defId } = target;
    const read = () => getValue(ws.getState().objects.find((o) => o.id === objectId)?.properties ?? null, defId) ?? null;
    const before = read();
    if (before === date) return null;
    const set = async (value: typeof before) => {
      await ws.getState().setPropertyValue(objectId, defId, value);
      await ws.getState().loadTasks(); // an object that is also a task shows its date there too
    };
    await set(date);
    // A failed write is said by the workspace, which keeps the error.
    return read() === date ? () => set(before) : null;
  }

  const move = async (target: DateTarget, date: string | null): Promise<void> => {
    const undo = await write(target, date);
    if (undo) undoToast(date ? `Moved to ${dayWord(date)}` : 'Date cleared', () => void undo());
  };

  /** A collection row's way to move its date; undefined for one with no date to write. */
  const forRow = (row: Row): ((date: string) => Promise<void>) | undefined => {
    if ('entity' in row && row.entity === 'block') return (date) => move({ taskId: row.id }, date);
    const type = ws.getState().objectTypes.find((t) => 'typeId' in row && t.id === row.typeId);
    return type?.properties.some((d) => d.id === 'due' && d.kind === 'date') ? (date) => move({ objectId: row.id, defId: 'due' }, date) : undefined;
  };

  return { move, forRow };
}
