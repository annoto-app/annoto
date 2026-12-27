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

/** One line of the note's map: a heading's, or a paragraph's or list item's under it. */
export interface MapLine {
  pos: number;
  /** The heading it belongs to, by its index in docOutline(); -1 before the first. */
  section: number;
  heading: boolean;
}

const isList = (node: PMNode): boolean => /List$/.test(node.type.name);

/**
 * The note drawn as lines, one per block (a list: one per item), at most `max`: a longer note shows every heading
 * and an even share of the rest, so its sections keep their proportions.
 */
export function mapLines(doc: PMNode, headings: OutlineHeading[], max: number): MapLine[] {
  const lines: MapLine[] = [];
  let section = -1;
  doc.forEach((block, offset) => {
    const end = offset + block.nodeSize;
    if (block.type.name !== 'heading') {
      if (isList(block)) block.forEach((_item, at) => lines.push({ pos: offset + 1 + at, section, heading: false }));
      else lines.push({ pos: offset, section, heading: false });
    }
    // The block itself, or what it holds: a heading in a quote or a toggle.
    while (section + 1 < headings.length && headings[section + 1].pos < end) {
      section++;
      lines.push({ pos: headings[section].pos, section, heading: true });
    }
  });
  const text = lines.length - headings.length;
  const room = Math.max(0, max - headings.length);
  if (text <= room) return lines;
  let seen = 0;
  return lines.filter((line) => line.heading || Math.floor((++seen * room) / text) > Math.floor(((seen - 1) * room) / text));
}
