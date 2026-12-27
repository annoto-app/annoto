import type { Node as PMNode } from '@tiptap/pm/model';

/**
 * Show a place in a note: a to-do (its reminder was clicked). The caret goes there, scrolled into view. The note's
 * editor takes it when it is open; else it waits for that editor to open.
 */
export const REVEAL_EVENT = 'annoto:reveal';

export type Reveal = { taskId: string };

export interface RevealRequest {
  objectId: string;
  what: Reveal;
  handled: boolean;
}

let pending: { objectId: string; what: Reveal } | null = null;

function reveal(objectId: string, what: Reveal): void {
  const detail: RevealRequest = { objectId, what, handled: false };
  document.dispatchEvent(new CustomEvent<RevealRequest>(REVEAL_EVENT, { detail }));
  pending = detail.handled ? null : { objectId, what };
}

export const revealTodo = (objectId: string, taskId: string): void => reveal(objectId, { taskId });

/** The place waiting for the editor of `objectId`, once. */
export function takePendingReveal(objectId: string): Reveal | null {
  if (pending?.objectId !== objectId) return null;
  const { what } = pending;
  pending = null;
  return what;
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
