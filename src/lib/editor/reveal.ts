import { Extension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Show a place in a note: a to-do (its reminder was clicked), or a line (the one behind an answer of Ask your notes).
 * The caret goes there, scrolled into view. The note's editor takes it when it is open; else it waits for that editor
 * to open.
 */
export const REVEAL_EVENT = 'annoto:reveal';

export type Reveal = { taskId: string } | { line: string };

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
export const revealLine = (objectId: string, line: string): void => reveal(objectId, { line });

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

const oneSpaced = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Where the paragraph, heading or list line that holds `line` starts in `doc`, or null when it is not there (edited
 *  since, or inside a block's own fields, as a meeting's summary is). `line` is as search reads it (docPlainText). */
export function lineStart(doc: PMNode, line: string): number | null {
  const wanted = oneSpaced(line);
  let found: number | null = null;
  if (!wanted) return null;
  doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, '', (leaf) => (leaf.type.name === 'wikilink' ? String(leaf.attrs.label) : ''));
    if (oneSpaced(text).includes(wanted)) found = pos + 1;
    return false;
  });
  return found;
}

const shownKey = new PluginKey<DecorationSet>('revealed');

/** Tints the line at `at` (lineStart) until the next edit or move of the caret; the tint fades on its own (blocks.css). */
export function tint(editor: Editor, at: number): void {
  editor.view.dispatch(editor.state.tr.setMeta(shownKey, at));
}

/** Draws the tint of a revealed line. A decoration, because the editor redraws its lines and takes back what is put on
 *  them from outside. */
export const Revealed = Extension.create({
  name: 'revealed',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: shownKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, shown) {
            const at = tr.getMeta(shownKey) as number | undefined;
            if (at === undefined) return tr.docChanged || tr.selectionSet ? DecorationSet.empty : shown;
            const $at = tr.doc.resolve(at);
            return DecorationSet.create(tr.doc, [Decoration.node($at.before(), $at.after(), { class: 'doc-revealed' })]);
          },
        },
        props: { decorations: (state) => shownKey.getState(state) },
      }),
    ];
  },
});
