import { newId } from '../db/ids';

/**
 * Files pasted / dropped into a note, waiting for their block's view to save
 * them. The node only carries `pendingId`; the view takes the file once
 * (so a re-render or a copy of the node never saves it twice).
 */
const pending = new Map<string, File>();

export function addPendingFile(file: File): string {
  const id = newId();
  pending.set(id, file);
  return id;
}

export function takePendingFile(id: string | null | undefined): File | undefined {
  if (!id) return undefined;
  const file = pending.get(id);
  pending.delete(id);
  return file;
}
