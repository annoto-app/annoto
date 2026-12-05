import { Node, mergeAttributes } from '@tiptap/core';

export const WikiLink = Node.create({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    // Read back from what renderHTML writes, so a pasted link (copy, ⌘L) keeps its target.
    return {
      targetId: { default: null, parseHTML: (el) => el.getAttribute('data-target-id') || null },
      label: { default: '', parseHTML: (el) => el.textContent ?? '' },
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
