import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { ObjectEmbedNodeView } from '../../components/doc-editor/ObjectEmbedNodeView';

/**
 * Block-level atom node embedding a saved object (task object → task row;
 * other → wide ObjectRefChip; dangling → "Missing object").
 * `attrs.objectId` (default null) picks the object; null shows a picker.
 * Serializes to `div[data-object-embed]` with `data-object-id`. Rendered
 * in the editor via {@link ObjectEmbedNodeView} (Task 2) (task row / ref chip /
 * picker). The plain `renderHTML` is the non-React fallback used by
 * `getHTML`/serialization.
 */
export const ObjectEmbedNode = Node.create({
  name: 'objectEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      objectId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-object-id'),
        renderHTML: (attrs) => (attrs.objectId ? { 'data-object-id': attrs.objectId as string } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-object-embed]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-object-embed': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ObjectEmbedNodeView);
  },
});
