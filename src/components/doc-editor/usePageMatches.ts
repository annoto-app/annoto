import { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { findState } from '../../lib/editor/findInDoc';
import { findInPage, sameMatch, showMatch, type PageMatches } from '../../lib/editor/findInPage';

const NONE: PageMatches = { before: [], after: [] };
/** Names of the highlights in blocks.css: painted over the page's own text, which React keeps. */
const ALL = 'find-page';
const CURRENT = 'find-page-current';

const canPaint = () => typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && 'highlights' in CSS;

function paint(name: string, ranges: Range[]): void {
  const highlight = new Highlight();
  ranges.forEach((r) => highlight.add(r));
  CSS.highlights.set(name, highlight);
}

/**
 * The matches of `query` in the page around the note, read again as that page changes (a live transcript grows), and
 * painted. `aside` is the one to stand out; null: the note's own does, or the first here when the note has none.
 */
export function usePageMatches(editor: Editor, query: string, aside: Range | null) {
  const [read, setRead] = useState<{ query: string | null; found: PageMatches }>({ query: null, found: NONE });

  useEffect(() => {
    const note = editor.view.dom.closest('.doc-editor');
    const root = note?.closest('.app-doc');
    let frame = 0;
    let isFirst = true;
    const later = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const found = note && root ? findInPage(root, note, query) : NONE;
        setRead({ query, found });
        // A note without the words: the first match around it is the one shown. Only for a new query, not as the page grows.
        const [first] = [...found.before, ...found.after];
        if (isFirst && first && findState(editor.state).matches.length === 0) showMatch(first.startContainer.parentElement);
        isFirst = false;
      });
    };
    later();
    const seen = new MutationObserver((changes) => { if (changes.some((c) => !note?.contains(c.target))) later(); });
    if (root) seen.observe(root, { childList: true, characterData: true, subtree: true });
    return () => { cancelAnimationFrame(frame); seen.disconnect(); };
  }, [editor, query]);

  const isRead = read.query === query;
  const found = isRead ? read.found : NONE;
  const ranges = useMemo(() => [...found.before, ...found.after], [found]);
  const inNote = !aside && findState(editor.state).matches.length > 0;
  const current = inNote || ranges.length === 0 ? null : aside ? sameMatch(ranges, aside) : 0;

  useEffect(() => {
    if (!canPaint()) return;
    paint(ALL, ranges);
    paint(CURRENT, current === null ? [] : [ranges[current]]);
    return () => { CSS.highlights.delete(ALL); CSS.highlights.delete(CURRENT); };
  }, [ranges, current]);

  return { ranges, before: found.before.length, current, isRead };
}
