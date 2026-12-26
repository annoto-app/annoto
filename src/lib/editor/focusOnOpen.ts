/** The object just made with its title already typed: its editor takes the caret when it opens, ready to write. */
let pending: string | null = null;

export function focusOnOpen(objectId: string): void {
  pending = objectId;
}

/** Whether the editor of `objectId` should take the caret; answers yes once. */
export function takeFocusOnOpen(objectId: string): boolean {
  if (pending !== objectId) return false;
  pending = null;
  return true;
}
