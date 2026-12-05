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
      // Text the person chose to show instead of the title ([[Title|alias]]). Null: the target's title, live.
      alias: { default: null, parseHTML: (el) => el.getAttribute('data-alias') || null },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wikilink]' }];
  },

  renderHTML({ HTMLAttributes }) {
    // The rest are global attributes, such as what a newer Annoto wrote (data-unknown-attrs).
    const { targetId, label, alias, ...rest } = HTMLAttributes as { targetId?: string; label?: string; alias?: string | null };
    return [
      'span',
      mergeAttributes(
        rest,
        { 'data-wikilink': '', 'data-target-id': targetId ?? '', class: 'wikilink' },
        alias ? { 'data-alias': alias } : {},
      ),
      alias || label || '',
    ];
  },
});
