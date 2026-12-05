import type { Node as PMNode } from '@tiptap/pm/model';

export interface OutlineHeading {
  /** The heading node's position in the doc. */
  pos: number;
  level: number;
  text: string;
}

/** A link chip reads as its label; other inline atoms (a date pill) add nothing. */
const leafText = (leaf: PMNode): string => (leaf.type.name === 'wikilink' ? String(leaf.attrs.label ?? '') : '');

/** The doc's headings in order, as people read them. An empty heading (one being typed) is left out. */
export function docOutline(doc: PMNode): OutlineHeading[] {
  const out: OutlineHeading[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const text = node.textBetween(0, node.content.size, '', leafText).trim();
      if (text) out.push({ pos, level: node.attrs.level as number, text });
      return false;
    }
    return !node.isTextblock; // a paragraph's words hold no heading
  });
  return out;
}
