import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { Plugin } from '@tiptap/pm/state';
import { QueryEmbedNodeView } from '../../components/doc-editor/QueryEmbedNodeView';

/**
 * A collection's cells take the focus, yet the browser keeps editing where the note's own cursor was: Backspace on
 * a cell deleted the whole table from the note. While the focus is in there, only a field may be written in.
 * Heard on the way down: Chromium sends the event to the cell, where the node view keeps it from the plugins.
 */
const onlyInFields = (event: Event): void => {
  const editor = event.currentTarget as HTMLElement;
  const focused = editor.ownerDocument.activeElement;
  if (!focused || focused === editor || !editor.contains(focused) || focused.matches('input, textarea')) return;
  event.preventDefault();
};
const EDITS = ['beforeinput', 'paste', 'cut'];

/**
 * Block-level atom node embedding a saved query. `attrs.queryId` (default null)
 * picks the query; null shows a picker. Serializes to `div[data-query-embed]`
 * with `data-query-id`. Rendered in the editor via {@link QueryEmbedNodeView}
 * (read-only results / picker). The plain `renderHTML` is the non-React
 * fallback used by `getHTML`/serialization.
 */
export const QueryEmbedNode = Node.create({
  name: 'queryEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      queryId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-query-id'),
        renderHTML: (attrs) => (attrs.queryId ? { 'data-query-id': attrs.queryId as string } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-query-embed]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-query-embed': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(QueryEmbedNodeView);
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      view: ({ dom }) => {
        EDITS.forEach((type) => dom.addEventListener(type, onlyInFields, true));
        return { destroy: () => EDITS.forEach((type) => dom.removeEventListener(type, onlyInFields, true)) };
      },
    })];
  },
});
