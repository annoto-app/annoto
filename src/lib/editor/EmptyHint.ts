import { Extension, getChangedRanges, isNodeEmpty } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { calloutKind, calloutLabel } from './Callout';

const hintKey = new PluginKey<DecorationSet>('emptyHint');

/** What an empty line of this block is for, when its block has a hint of its own. */
function blockHint(parent: PMNode | null, index: number): string | null {
  if (parent?.type.name === 'taskItem') return 'To-do';
  if (index > 0) return null;
  if (parent?.type.name === 'toggle') return 'Toggle';
  const kind = parent?.type.name === 'blockquote' ? calloutKind(parent.attrs) : null;
  return kind && calloutLabel(kind);
}

/** The hints of the empty lines between two positions. */
function hintsIn(doc: PMNode, from: number, to: number, placeholder: string): Decoration[] {
  const noteClass = isNodeEmpty(doc) ? 'is-empty is-editor-empty' : 'is-empty';
  const hints: Decoration[] = [];
  doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (!node.isTextblock) return true;
    if (!isNodeEmpty(node)) return false;
    hints.push(Decoration.node(pos, pos + node.nodeSize, { class: noteClass, 'data-placeholder': blockHint(parent, index) ?? placeholder }));
    return false;
  });
  return hints;
}

const allHints = (doc: PMNode, placeholder: string): DecorationSet =>
  DecorationSet.create(doc, hintsIn(doc, 0, doc.content.size, placeholder));

/** The line an edit stayed inside, as when typing; null when it changed more than the text of one line. */
function lineTyped(tr: Transaction): { from: number; to: number } | null {
  const [change, ...others] = getChangedRanges(tr);
  if (!change || others.length) return null;
  const [$old, $new] = [tr.before.resolve(change.oldRange.from), tr.doc.resolve(change.newRange.from)];
  const isInside = $old.parent.isTextblock && $new.parent.isTextblock && change.oldRange.to <= $old.end() && change.newRange.to <= $new.end();
  return isInside ? { from: $new.before(), to: $new.after() } : null;
}

/** The hints after an edit. Typing reads only its own line again, so a long note keeps up; any other edit reads them all. */
function hintsAfter(tr: Transaction, before: DecorationSet, placeholder: string): DecorationSet {
  const { doc } = tr;
  const line = lineTyped(tr);
  if (!line || isNodeEmpty(doc) !== isNodeEmpty(tr.before)) return allHints(doc, placeholder);
  const hints = before.map(tr.mapping, doc);
  const old = hints.find(line.from, line.to).filter((hint) => hint.from === line.from && hint.to === line.to);
  return hints.remove(old).add(doc, hintsIn(doc, line.from, line.to, placeholder));
}

/**
 * The grey hint of an empty line: every empty to-do, toggle and callout has its own, not only the one with the caret; the
 * others show the note's hint, on the first line of an empty note (app.css picks which hints show).
 *
 * Not TipTap's Placeholder: since 3.35 that one asks for the text while `editor.state` is still the note before the
 * edit, so a position in the new note is out of range, and a note just emptied does not get its hint back.
 */
export const EmptyHint = Extension.create<{ placeholder: string }>({
  name: 'emptyHint',

  addOptions() {
    return { placeholder: '' };
  },

  addProseMirrorPlugins() {
    const { editor, options } = this;
    return [
      new Plugin<DecorationSet>({
        key: hintKey,
        state: {
          init: (_config, state) => allHints(state.doc, options.placeholder),
          apply: (tr, hints) => (tr.docChanged ? hintsAfter(tr, hints, options.placeholder) : hints),
        },
        props: { decorations: (state) => (editor.isEditable ? hintKey.getState(state) : null) },
      }),
    ];
  },
});
