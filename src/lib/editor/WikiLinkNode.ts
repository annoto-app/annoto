import { Node, mergeAttributes } from '@tiptap/core';

export const WikiLink = Node.create({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      targetId: { default: null },
      label: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wikilink]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const attrs = HTMLAttributes as { targetId?: string; label?: string };
    return [
      'span',
      mergeAttributes(
        { 'data-wikilink': '', 'data-target-id': attrs.targetId ?? '', class: 'wikilink' },
      ),
      attrs.label ?? '',
    ];
  },
});
