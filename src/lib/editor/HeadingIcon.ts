import { Extension } from '@tiptap/core';

/** Section icons a heading can carry (drawn by CSS — see `h2[data-icon]` in app.css). */
export const HEADING_ICONS = ['target', 'pen', 'moon', 'history'] as const;
export type HeadingIcon = (typeof HEADING_ICONS)[number];

/**
 * Template section styling as global attributes (StarterKit nodes stay as is):
 * - heading `icon` (`data-icon`) — the section glyph (Focus ◎, Notes ✎, End of day ☾)
 * - paragraph `variant: 'caption'` (`data-variant`) — the muted line under a
 *   section title. Not kept on split, so Enter after a caption writes normal text.
 */
export const HeadingIconAttr = Extension.create({
  name: 'headingIcon',
  addGlobalAttributes() {
    return [{
      types: ['heading'],
      attributes: {
        icon: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-icon'),
          renderHTML: (attrs) => (attrs.icon ? { 'data-icon': attrs.icon as string } : {}),
        },
      },
    }, {
      types: ['paragraph'],
      attributes: {
        variant: {
          default: null,
          keepOnSplit: false,
          parseHTML: (el) => el.getAttribute('data-variant'),
          renderHTML: (attrs) => (attrs.variant ? { 'data-variant': attrs.variant as string } : {}),
        },
      },
    }];
  },
});
