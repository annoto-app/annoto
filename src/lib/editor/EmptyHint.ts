import { Extension, isNodeEmpty } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const hintKey = new PluginKey<DecorationSet>('emptyHint');

function hintDecorations(doc: PMNode, placeholder: string): DecorationSet {
  const noteClass = isNodeEmpty(doc) ? 'is-empty is-editor-empty' : 'is-empty';
  const marks: Decoration[] = [];
  doc.descendants((node, pos, parent, index) => {
    if (!node.isTextblock) return true;
    if (!isNodeEmpty(node)) return false;
    const own = parent?.type.name === 'taskItem' ? 'To-do' : parent?.type.name === 'toggle' && index === 0 ? 'Toggle' : placeholder;
    marks.push(Decoration.node(pos, pos + node.nodeSize, { class: noteClass, 'data-placeholder': own }));
    return false;
  });
  return DecorationSet.create(doc, marks);
}

/**
 * The grey hint of an empty line: every empty to-do and toggle has its own, not only the one with the caret; the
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
          init: (_config, state) => hintDecorations(state.doc, options.placeholder),
          apply: (tr, hints, _before, state) => (tr.docChanged ? hintDecorations(state.doc, options.placeholder) : hints),
        },
        props: { decorations: (state) => (editor.isEditable ? hintKey.getState(state) : null) },
      }),
    ];
  },
});
