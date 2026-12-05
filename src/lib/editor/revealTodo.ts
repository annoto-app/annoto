import type { Node as PMNode } from '@tiptap/pm/model';

/**
 * Show a to-do in its note (a reminder's notification was clicked): the caret at the end of its line, scrolled into
 * view. The note's editor takes it when it is open; else it waits for that editor to open.
 */
export const REVEAL_TODO_EVENT = 'annoto:reveal-todo';

export interface RevealTodo {
  objectId: string;
  taskId: string;
  handled: boolean;
}

let pending: { objectId: string; taskId: string } | null = null;

export function revealTodo(objectId: string, taskId: string): void {
  const detail: RevealTodo = { objectId, taskId, handled: false };
  document.dispatchEvent(new CustomEvent<RevealTodo>(REVEAL_TODO_EVENT, { detail }));
  pending = detail.handled ? null : { objectId, taskId };
}

/** The to-do waiting for the editor of `objectId`, once. */
export function takePendingReveal(objectId: string): string | null {
  if (pending?.objectId !== objectId) return null;
  const { taskId } = pending;
  pending = null;
  return taskId;
}

/** Where the line of to-do `taskId` ends in `doc`, or null when it is not there (done and deleted since). */
export function todoLineEnd(doc: PMNode, taskId: string): number | null {
  let found: number | null = null;
  doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node.type.name !== 'taskItem' || node.attrs.id !== taskId) return true;
    const line = node.firstChild;
    found = line?.isTextblock ? pos + 2 + line.content.size : pos + 1;
    return false;
  });
  return found;
}
