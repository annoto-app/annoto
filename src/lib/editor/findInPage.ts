import { still } from '../motion/motion';
import { foldCase, occurrences } from './findInDoc';

/** Matches in the page around the note: before it (title, properties) and after it (live transcript, summary). */
export interface PageMatches {
  before: Range[];
  after: Range[];
}

/** Text in two of these is never one phrase; a span or a link is part of the text around it. */
const BLOCKS = 'p, h1, h2, h3, h4, li, button, strong, time, div, section, aside';
/** Between two blocks: matches no typed text. */
const BREAK = '\uFFFC';

/** `display: contents` (the properties) has no box, so it reads as not visible, but what is in it shows. */
const isHidden = (el: Element): boolean =>
  el.hasAttribute('inert') || (el.checkVisibility?.() === false && getComputedStyle(el).display !== 'contents');

/** Where `match` is in `ranges` read again since: the first at or after it, as the browser keeps a range in its place. */
export function sameMatch(ranges: Range[], match: Range): number {
  const i = ranges.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_START, match) >= 0);
  return i < 0 ? ranges.length - 1 : i;
}

/** Scrolls a match to the middle of whatever scrolls around it. */
export function showMatch(el: Element | null): void {
  el?.scrollIntoView?.({ block: 'center', behavior: still() ? 'auto' : 'smooth' });
}

/** Every place `query` can be read in `root` outside `note` (the editor finds its own), ignoring case, in page order. */
export function findInPage(root: Element, note: Element, query: string): PageMatches {
  const found: PageMatches = { before: [], after: [] };
  const needle = foldCase(query);
  if (!needle) return found;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => {
    if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
    return n === note || isHidden(n as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  });
  let text = '';
  let block: Element | null = null;
  const at: { node: Text; offset: number }[] = []; // at[i]: where text[i] is on the page
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const own = node.parentElement!.closest(BLOCKS);
    if (own !== block) { text += BREAK; at.push({ node, offset: 0 }); }
    block = own;
    for (let offset = 0; offset < node.data.length; offset++) at.push({ node, offset });
    text += foldCase(node.data);
  }

  for (const i of occurrences(text, needle)) {
    const range = document.createRange();
    const last = at[i + needle.length - 1];
    range.setStart(at[i].node, at[i].offset);
    range.setEnd(last.node, last.offset + 1);
    const isBefore = note.compareDocumentPosition(at[i].node) & Node.DOCUMENT_POSITION_PRECEDING;
    (isBefore ? found.before : found.after).push(range);
  }
  return found;
}
