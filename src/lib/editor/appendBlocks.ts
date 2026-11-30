import type { ProseMirrorJSON } from '../../types/domain';

/**
 * Blocks to add at the end of a note while its editor may be open (a meeting's transcript). An open
 * DocEditor takes them into its own document, so its pending save cannot write over them.
 */
export const APPEND_BLOCKS_EVENT = 'annoto:append-blocks';

export interface AppendBlocks {
  objectId: string;
  blocks: ProseMirrorJSON[];
  /** Set by the editor that took the blocks. */
  handled: boolean;
}

/** True when an open editor of the note took the blocks; false when the note is not open. */
export function appendViaOpenEditor(objectId: string, blocks: ProseMirrorJSON[]): boolean {
  const detail: AppendBlocks = { objectId, blocks, handled: false };
  document.dispatchEvent(new CustomEvent<AppendBlocks>(APPEND_BLOCKS_EVENT, { detail }));
  return detail.handled;
}

/** New attrs for a recording block (its summary) while the note's editor may be open. */
export const UPDATE_RECORDING_EVENT = 'annoto:update-recording';

export interface UpdateRecording {
  objectId: string;
  recordingId: string;
  attrs: Record<string, unknown>;
  handled: boolean;
}

/** True when an open editor of the note had the block and took the attrs. */
export function updateViaOpenEditor(objectId: string, recordingId: string, attrs: Record<string, unknown>): boolean {
  const detail: UpdateRecording = { objectId, recordingId, attrs, handled: false };
  document.dispatchEvent(new CustomEvent<UpdateRecording>(UPDATE_RECORDING_EVENT, { detail }));
  return detail.handled;
}
