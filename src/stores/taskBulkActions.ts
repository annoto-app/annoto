// The same change on many to-dos at once. Kept out of useWorkspaceStore.ts, which spreads it in.
import type { Repos } from '../lib/db/index';
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../types/domain';
import { extractTodos, setTodoDue, setTodoState } from '../lib/editor/doc';
import { todayIso } from '../lib/date/day';
import { resolveTaskDef, labelChoiceForState } from '../lib/tasks/statusLabel';
import type { TaskItem, TaskState } from '../lib/tasks/types';
import { getValue, setValueInMap, type PropertyValue } from '../lib/types/propertyValues';

/** One to-do's new state or day; `property` puts a task object's own value back as it was. */
export type TaskEdit =
  | { taskId: string; state: TaskState }
  | { taskId: string; date: string | null }
  | { taskId: string; property: { defId: string; value: unknown } };

export interface TaskEdited {
  /** What puts back everything that changed: give it to editTasks again. */
  back: TaskEdit[];
  /** How many could not be changed. What was already so is neither. */
  failed: number;
}

export interface TaskBulkActions {
  /** Changes many to-dos. A note is written once, with all of its own or none; what fails is counted, never hidden. */
  editTasks(edits: TaskEdit[]): Promise<TaskEdited>;
}

interface StoreSlice {
  tasks: TaskItem[];
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  loadTasks(): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  set: (patch: Partial<StoreSlice>) => void;
  guard: (fn: () => Promise<void>) => Promise<void>;
  reindexObject: (id: string) => Promise<void>;
  writeProperties: (objectId: string, type: ObjectType | undefined, properties: Record<string, unknown>) => Promise<void>;
  bumpDocReplaced: (ids: string[]) => void;
}

/** A property write for a task object; null when it is already so, or it has nowhere to put it. */
interface Write { defId: string; value: unknown; before: unknown }

function objectWrite(edit: TaskEdit, task: TaskItem, object: AnnotoObject, type: ObjectType): Write | null | 'cannot' {
  const read = (defId: string) => getValue(object.properties, defId) ?? null;
  const write = (defId: string, value: unknown): Write | null => (read(defId) === value ? null : { defId, value, before: read(defId) });
  if ('property' in edit) return write(edit.property.defId, edit.property.value);
  if ('date' in edit) {
    const def = type.properties.find((d) => d.kind === 'date');
    return def ? write(def.id, edit.date) : 'cannot';
  }
  if (task.state === edit.state) return null;
  const found = resolveTaskDef(type.properties);
  if (!found) return 'cannot';
  const value = found.def.kind === 'checkbox' ? edit.state : labelChoiceForState(found.def, edit.state);
  return value === null ? 'cannot' : write(found.def.id, value);
}

/** `doc` with every edit that changes something, and what puts each back. */
function editDoc(doc: ProseMirrorJSON, edits: TaskEdit[]): { doc: ProseMirrorJSON; back: TaskEdit[]; missing: number } {
  // The pill's own day, not the daily note's it falls back to: putting it back takes the pill off again.
  const was = new Map(extractTodos(doc).map((t) => [t.taskId, t]));
  let next = doc;
  let missing = 0;
  const back: TaskEdit[] = [];
  for (const edit of edits) {
    const todo = was.get(edit.taskId);
    if (!todo) missing += 1;
    else if ('state' in edit && todo.state !== edit.state) {
      next = setTodoState(next, edit.taskId, edit.state, todayIso());
      back.push({ taskId: edit.taskId, state: todo.state });
    } else if ('date' in edit && todo.date !== edit.date) {
      next = setTodoDue(next, edit.taskId, edit.date, undefined, todayIso());
      back.push({ taskId: edit.taskId, date: todo.date });
    }
  }
  return { doc: next, back, missing };
}

export function taskBulkActions({ repos, get, set, guard, reindexObject, writeProperties, bumpDocReplaced }: Deps): TaskBulkActions {
  /** After a write: the change is made, so a failed reindex is not the change failing. */
  const reindex = (id: string) => reindexObject(id).catch((e: unknown) => console.error('reindex after a bulk change', e));

  async function editNote(objectId: string, edits: TaskEdit[]): Promise<TaskEdited> {
    const stored = await repos.objectDocs.get(objectId);
    if (!stored) return { back: [], failed: edits.length };
    const { doc, back, missing } = editDoc(stored, edits);
    if (back.length) {
      await repos.objectDocs.save(objectId, doc);
      await reindex(objectId);
    }
    return { back, failed: missing };
  }

  async function editObject(edit: TaskEdit, task: TaskItem): Promise<TaskEdited> {
    const object = get().objects.find((o) => o.id === task.objectId);
    const type = object && get().objectTypes.find((t) => t.id === object.typeId);
    if (!object || !type) return { back: [], failed: 1 };
    const write = objectWrite(edit, task, object, type);
    if (write === 'cannot' || write === null) return { back: [], failed: write ? 1 : 0 };
    await writeProperties(object.id, type, setValueInMap(object.properties, write.defId, write.value as PropertyValue));
    await reindex(object.id);
    return { back: [{ taskId: edit.taskId, property: { defId: write.defId, value: write.before } }], failed: 0 };
  }

  return {
    editTasks: async (edits) => {
      const back: TaskEdit[] = [];
      let failed = 0;
      const notes = new Map<string, TaskEdit[]>();
      const changedNotes: string[] = [];
      let wroteObjects = false;
      const attempt = async (count: number, run: () => Promise<TaskEdited>): Promise<number> => {
        try {
          const result = await run();
          back.push(...result.back);
          failed += result.failed;
          return result.back.length;
        } catch (e) {
          console.error('bulk to-do change', e);
          failed += count;
          return 0;
        }
      };
      await guard(async () => {
        for (const edit of edits) {
          const task = get().tasks.find((t) => t.taskId === edit.taskId);
          if (!task) failed += 1;
          else if (task.kind === 'todo') notes.set(task.objectId, [...(notes.get(task.objectId) ?? []), edit]);
          else if (await attempt(1, () => editObject(edit, task))) wroteObjects = true;
        }
        for (const [objectId, own] of notes) {
          if (await attempt(own.length, () => editNote(objectId, own))) changedNotes.push(objectId);
        }
        if (wroteObjects) set({ objects: await repos.objects.findAll() });
        await get().loadTasks();
        if (changedNotes.length) bumpDocReplaced(changedNotes);
      });
      return { back, failed };
    },
  };
}
