import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { docPlainText } from './doc';
import { isNodeShape } from './docShape';

// What a newer Annoto wrote and this one does not know, kept as it is (unknownContent.ts converts at the editor's
// edges): a block or inline node becomes a read-only placeholder holding the original JSON in `raw`, a mark becomes
// `unknownMark`, and attributes a known node or mark does not define wait in `unknownAttrs`.

export const UNKNOWN_BLOCK = 'unknownBlock';
export const UNKNOWN_INLINE = 'unknownInline';
export const UNKNOWN_MARK = 'unknownMark';
export const UNKNOWN_ATTRS = 'unknownAttrs';

const NEEDS_NEWER = 'This block needs a newer Annoto';

const rawAttr = { raw: { default: null, rendered: false } };

/** The JSON a pasted placeholder carries, when it is node-shaped (a paste is never trusted to be). */
function rawFrom(el: HTMLElement): { raw: unknown } | false {
  try {
    const raw: unknown = JSON.parse(el.getAttribute('data-raw') ?? '');
    return isNodeShape(raw) ? { raw } : false;
  } catch {
    return false;
  }
}

/** The words inside a node, for the placeholder to show. */
const wordsOf = (raw: unknown): string => (isNodeShape(raw) ? docPlainText({ type: 'doc', content: [raw as ProseMirrorJSON] }) : '');

export const UnknownBlock = Node.create({
  name: UNKNOWN_BLOCK,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => rawAttr,
  parseHTML: () => [{ tag: 'div[data-unknown-block]', getAttrs: rawFrom }],
  renderHTML({ node, HTMLAttributes }) {
    const words = wordsOf(node.attrs.raw);
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-unknown-block': '',
        'data-raw': JSON.stringify(node.attrs.raw),
        class: 'unknown-block',
        contenteditable: 'false',
      }),
      ['p', { class: 'unknown-block__title' }, NEEDS_NEWER],
      ['p', { class: 'unknown-block__line' }, 'Update Annoto to see and edit it. It stays in this note as it is.'],
      ...(words ? [['p', { class: 'unknown-block__words' }, words]] : []),
    ];
  },
});

export const UnknownInline = Node.create({
  name: UNKNOWN_INLINE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => rawAttr,
  parseHTML: () => [{ tag: 'span[data-unknown-inline]', getAttrs: rawFrom }],
  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-unknown-inline': '',
        'data-raw': JSON.stringify(node.attrs.raw),
        class: 'unknown-inline',
        title: 'This needs a newer Annoto',
      }),
      wordsOf(node.attrs.raw) || 'Needs a newer Annoto',
    ];
  },
});

export const UnknownMark = Mark.create({
  name: UNKNOWN_MARK,
  // Typing at its edge writes plain text, and several unknown marks can sit on the same text.
  inclusive: false,
  excludes: '',
  addAttributes: () => rawAttr,
  parseHTML: () => [{ tag: 'span[data-unknown-mark]', getAttrs: rawFrom }],
  renderHTML: ({ mark, HTMLAttributes }) =>
    ['span', mergeAttributes(HTMLAttributes, { 'data-unknown-mark': '', 'data-raw': JSON.stringify(mark.attrs.raw) }), 0],
});

/** The attributes a pasted node brought from a newer Annoto, when they are an object (a paste is never trusted to be). */
function unknownAttrsFrom(el: HTMLElement): Record<string, unknown> | null {
  try {
    const attrs: unknown = JSON.parse(el.getAttribute('data-unknown-attrs') ?? '');
    return typeof attrs === 'object' && attrs !== null && !Array.isArray(attrs) ? (attrs as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** `unknownAttrs` on every node and mark: the attributes a newer Annoto gave it that this one does not define.
 *  They ride along in `data-unknown-attrs`, so a cut, copy or paste inside Annoto keeps them.
 *  A split leaves them on the first half only, as an id among them must stay unique. */
export const UnknownAttrs = Extension.create({
  name: UNKNOWN_ATTRS,
  addGlobalAttributes() {
    const types = this.extensions.map((e) => e.name).filter((name) => name !== 'text');
    const attribute = {
      default: null,
      keepOnSplit: false,
      parseHTML: unknownAttrsFrom,
      renderHTML: (attrs: Record<string, unknown>) =>
        attrs[UNKNOWN_ATTRS] ? { 'data-unknown-attrs': JSON.stringify(attrs[UNKNOWN_ATTRS]) } : {},
    };
    return [{ types, attributes: { [UNKNOWN_ATTRS]: attribute } }];
  },
});

export const UNKNOWN_CONTENT = [UnknownBlock, UnknownInline, UnknownMark, UnknownAttrs];
