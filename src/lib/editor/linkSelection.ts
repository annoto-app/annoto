import type { Editor } from '@tiptap/core';

/** Turn the selected words into a `[[` query — the object picker opens
 *  pre-filled, and picking (or creating) an object replaces them with a chip. */
export function linkSelectionToObject(editor: Editor): void {
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, ' ').trim();
  editor.chain().focus().insertContentAt({ from, to }, `[[${text}`).run();
}
