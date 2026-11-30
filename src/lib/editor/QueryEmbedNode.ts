import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { QueryEmbedNodeView } from '../../components/doc-editor/QueryEmbedNodeView';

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
});
