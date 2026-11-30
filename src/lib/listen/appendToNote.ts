import type { ProseMirrorJSON } from '../../types/domain';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { appendViaOpenEditor, updateViaOpenEditor } from '../editor/appendBlocks';

/**
 * Adds a recording's blocks at the end of its note (meeting recording spec §4.3): through the note's
 * open editor when there is one, so a pending edit cannot write over them; else in the stored doc,
 * read back to be sure it was kept. Throws when the note is gone or the save did not hold.
 */
export async function appendToNote(
  ws: WorkspaceStore,
  readDoc: (objectId: string) => Promise<ProseMirrorJSON | null>,
  noteId: string,
  blocks: ProseMirrorJSON[],
): Promise<void> {
  if (!ws.getState().objects.some((o) => o.id === noteId)) throw new Error('The note was deleted');
  if (appendViaOpenEditor(noteId, blocks)) return;
  const doc = await ws.getState().getDoc(noteId);
  const content = [...(doc.content ?? []), ...blocks];
  await ws.getState().saveDoc(noteId, { ...doc, content });
  // saveDoc reports failures in the workspace's error line and resolves: check what was kept.
  const saved = await readDoc(noteId);
  if ((saved?.content?.length ?? 0) < content.length) throw new Error('The note could not be saved');
  ws.setState((s) => ({ docReplacedVersion: s.docReplacedVersion + 1 }));
}

/**
 * Sets attrs on a recording block of a note (its summary, spec §4.3): through the open editor when
 * there is one, else in the stored doc, read back. Throws when the note or the block is gone.
 */
export async function updateRecording(
  ws: WorkspaceStore,
  readDoc: (objectId: string) => Promise<ProseMirrorJSON | null>,
  noteId: string,
  recordingId: string,
  attrs: Record<string, unknown>,
): Promise<void> {
  if (!ws.getState().objects.some((o) => o.id === noteId)) throw new Error('The note was deleted');
  if (updateViaOpenEditor(noteId, recordingId, attrs)) return;
  const doc = await ws.getState().getDoc(noteId);
  const isIt = (b: ProseMirrorJSON) => b.type === 'meetingRecording' && b.attrs?.recordingId === recordingId;
  if (!(doc.content ?? []).some(isIt)) throw new Error('The recording is no longer in the note');
  const content = (doc.content ?? []).map((b) => (isIt(b) ? { ...b, attrs: { ...b.attrs, ...attrs } } : b));
  await ws.getState().saveDoc(noteId, { ...doc, content });
  const kept = (await readDoc(noteId))?.content?.find(isIt);
  if (!kept || Object.entries(attrs).some(([k, v]) => JSON.stringify(kept.attrs?.[k]) !== JSON.stringify(v))) throw new Error('The note could not be saved');
  ws.setState((s) => ({ docReplacedVersion: s.docReplacedVersion + 1 }));
}
