import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { blockPositions, type Gap } from './blockMove';

// Where the blocks of a note are on screen, for the handle in the margin (blockHandle.ts). Reads only.

const HANDLE = { width: 18, height: 22, gap: 2 };
/** A heading's fold chevron takes the first place left of it. */
const CHEVRON_ROOM = 24;
/** Two drop places closer than this are one height: the pointer's x says which depth. */
const SAME_LINE = 4;
const DEPTH_SLACK = 30;

export const elementAt = (view: EditorView, pos: number): HTMLElement | null => {
  const dom = view.nodeDOM(pos);
  return dom instanceof HTMLElement ? dom : null;
};

/** What a fold or a closed toggle hides has no box. */
const boxAt = (view: EditorView, pos: number): DOMRect | null => {
  const box = elementAt(view, pos)?.getBoundingClientRect();
  return box && box.height > 0 ? box : null;
};

/** The deepest block level with `y`. */
export function blockAtHeight(view: EditorView, y: number): number | null {
  let found: number | null = null;
  for (const pos of blockPositions(view.state.doc)) {
    const box = boxAt(view, pos);
    if (box && y >= box.top && y <= box.bottom) found = pos;
  }
  return found;
}

/** Where the handle of the block at `pos` goes, in window coordinates: left of it, level with its first line. */
export function handleSpot(view: EditorView, pos: number): { left: number; top: number } | null {
  const dom = elementAt(view, pos);
  if (!dom) return null;
  // Left of the whole card or quote, and of a list's markers and checkboxes.
  const outer = dom.closest<HTMLElement>('.bk, blockquote') ?? (dom.tagName === 'LI' ? dom.parentElement! : dom);
  const chevron = dom.matches('h1, h2, h3') && dom.querySelector('.fold-toggle') ? CHEVRON_ROOM : 0;
  const line = dom.matches('p, h1, h2, h3') ? dom : dom.querySelector<HTMLElement>('p, h1, h2, h3');
  const box = dom.getBoundingClientRect();
  const lineHeight = line ? parseFloat(getComputedStyle(line).lineHeight) || HANDLE.height : HANDLE.height;
  const lineTop = line ? line.getBoundingClientRect().top : box.top + 4;
  return { left: outer.getBoundingClientRect().left - HANDLE.width - HANDLE.gap - chevron, top: lineTop + (lineHeight - HANDLE.height) / 2 };
}

export interface Target {
  at: number;
  /** The line that says so. */
  left: number;
  top: number;
  width: number;
}

/** The line for a gap, or null when it is inside something folded away. */
function lineFor(view: EditorView, doc: PMNode, gap: Gap): Target | null {
  const $at = doc.resolve(gap.at);
  const parent = $at.parent;
  let index = $at.index();
  const after = index < parent.childCount ? boxAt(view, gap.at) : null;
  if (index < parent.childCount && !after) return null;
  let start = gap.at;
  let before: DOMRect | null = null;
  // At the very end of the note a folded tail has no box: the line goes under the last thing in sight.
  while (!before && index > 0) {
    start -= parent.child(--index).nodeSize;
    before = boxAt(view, start);
    if (parent.type.name !== 'doc') break;
  }
  const box = after ?? before;
  if (!box) return null;
  const top = before && after ? (before.bottom + after.top) / 2 : after ? after.top - 2 : before!.bottom + 2;
  return { at: gap.at, left: box.left, top, width: box.width };
}

/** The lines of a drag, measured once: on a long note measuring them takes longer than a frame. */
export interface Lines {
  text: DOMRect;
  all: Target[];
}

/** The lines where they are now: moved with the scroll, measured again when the note itself changed size. */
export function linesNow(view: EditorView, gaps: Gap[], last: Lines | null): Lines {
  const text = view.dom.getBoundingClientRect();
  if (last && last.text.width === text.width && last.text.height === text.height) {
    const [dx, dy] = [text.left - last.text.left, text.top - last.text.top];
    return dx || dy ? { text, all: last.all.map((line) => ({ ...line, left: line.left + dx, top: line.top + dy })) } : last;
  }
  return { text, all: gaps.map((gap) => lineFor(view, view.state.doc, gap)).filter((line): line is Target => line !== null) };
}

/** The drop place nearest the pointer. */
export function targetAt(lines: Target[], x: number, y: number): Target | null {
  if (!lines.length) return null;
  const nearest = lines.reduce((least, line) => Math.min(least, Math.abs(line.top - y)), Infinity);
  const level = lines.filter((line) => Math.abs(line.top - y) <= nearest + SAME_LINE).sort((a, b) => b.left - a.left);
  return level.find((line) => line.left <= x + DEPTH_SLACK) ?? level[level.length - 1];
}
