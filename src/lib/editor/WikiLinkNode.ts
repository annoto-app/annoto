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
    // The rest are global attributes, such as what a newer Annoto wrote (data-unknown-attrs).
    const { targetId, label, ...rest } = HTMLAttributes as { targetId?: string; label?: string };
    return [
      'span',
      mergeAttributes(rest, { 'data-wikilink': '', 'data-target-id': targetId ?? '', class: 'wikilink' }),
      label ?? '',
    ];
  },
});
