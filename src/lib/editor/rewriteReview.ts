import { Extension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { factChanges, type FactChanges } from '../ai/rewriteFacts';
import { wordDiff, type DiffPart } from '../history/versionDiff';

/** A rewrite just put in, until the person carries on: where the new text is and what it did to the old one. */
export interface RewriteReview extends FactChanges {
  from: number;
  to: number;
  /** The answer was the text as it stood. */
  unchanged: boolean;
}

interface Shown { review: RewriteReview; marks: DecorationSet }

const reviewKey = new PluginKey<Shown | null>('rewriteReview');

/** Whether this editor shows what a rewrite changed (a note does, a capture box doesn't). */
export const reviewsRewrites = (state: EditorState): boolean => reviewKey.get(state) !== undefined;

export const rewriteReview = (state: EditorState): RewriteReview | null => reviewKey.getState(state)?.review ?? null;

/** The text between `from` and `to` with, for each of its characters, the position it comes from. `leaf` as in
 *  textBetween, whose text this is. */
function mappedText(doc: PMNode, from: number, to: number, leaf: (node: PMNode) => string): { text: string; at: number[] } {
  let text = '';
  const at: number[] = [];
  const put = (s: string, pos: (i: number) => number) => {
    text += s;
    for (let i = 0; i < s.length; i++) at.push(pos(i));
  };
  let first = true;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      if (!first) put('\n', () => pos);
      first = false;
    } else if (node.isText) {
      const start = Math.max(from, pos);
      put(node.text!.slice(start - pos, to - pos), (i) => start + i);
    } else if (node.isLeaf) put(leaf(node), () => pos);
  });
  return { text, at };
}

function removedWords(text: string): HTMLElement {
  const del = document.createElement('del');
  del.className = 'rewrite-del';
  del.contentEditable = 'false';
  del.textContent = text;
  return del;
}

/** The words that came, tinted, and the ones that went, struck through where they were. */
function marksOf(doc: PMNode, parts: readonly DiffPart[], at: readonly number[], end: number): DecorationSet {
  const marks: Decoration[] = [];
  let o = 0;
  for (const { op, text } of parts) {
    if (op === 'removed') {
      const gone = text.replace(/\s+/g, ' ').trim();
      if (gone) marks.push(Decoration.widget(at[o] ?? end, () => removedWords(gone), { side: -1, key: `del-${o}-${gone}` }));
      continue;
    }
    const start = o + (text.length - text.trimStart().length);
    const last = o + text.trimEnd().length - 1;
    if (op === 'added' && last >= start) marks.push(Decoration.inline(at[start], at[last] + 1, { nodeName: 'ins', class: 'rewrite-ins' }));
    o += text.length;
  }
  return DecorationSet.create(doc, marks);
}

/** Shows what replacing `before` with the text now between `from` and `to` changed. Too different to read word by word
 *  (a translation, a list made of a sentence), only the facts are compared. */
export function showRewrite(editor: Editor, before: string, from: number, to: number, leaf: (node: PMNode) => string): void {
  const { doc, tr } = editor.state;
  const { text, at } = mappedText(doc, from, to, leaf);
  const parts = wordDiff(before, text);
  const review: RewriteReview = { from, to, unchanged: before === text, ...factChanges(before, text, parts !== null) };
  editor.view.dispatch(tr.setMeta(reviewKey, { review, marks: parts ? marksOf(doc, parts, at, to) : DecorationSet.empty }));
}

export function closeReview(editor: Editor): void {
  if (rewriteReview(editor.state)) editor.view.dispatch(editor.state.tr.setMeta(reviewKey, null));
}

/** Carrying on is keeping it: an edit, an undo or the caret moved elsewhere ends the review, and so does Esc. */
export const RewriteReviewMarks = Extension.create({
  name: 'rewriteReview',
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin<Shown | null>({
        key: reviewKey,
        state: {
          init: () => null,
          apply(tr, shown) {
            const next = tr.getMeta(reviewKey) as Shown | null | undefined;
            if (next !== undefined) return next;
            return tr.docChanged || tr.selectionSet ? null : shown;
          },
        },
        props: {
          decorations: (state) => reviewKey.getState(state)?.marks,
          handleKeyDown(view, event) {
            if (event.key !== 'Escape' || !rewriteReview(view.state)) return false;
            closeReview(editor);
            return true;
          },
        },
      }),
    ];
  },
});
