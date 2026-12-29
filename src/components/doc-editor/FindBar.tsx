import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { Editor } from '@tiptap/core';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Search, X } from '../../lib/icons/ui';
import { findState, matchFrom, replaceAll, replaceCurrent, setFind } from '../../lib/editor/findInDoc';
import { usePageMatches } from './usePageMatches';
import { showMatch } from '../../lib/editor/findInPage';
import { revealPos } from '../../lib/editor/folding';

interface Props {
  editor: Editor;
  /** Asked again while open (⌘F a second time): select the query to type over it. */
  focusSignal: number;
  onClose: () => void;
}

/** Frames a closed transcript may take to open around its match. */
const OPENING_FRAMES = 5;

/** Brings the highlighted match into view, after the decorations drew it. What is folded or closed around it opens. */
function revealCurrent(editor: Editor) {
  const { matches, current } = findState(editor.state);
  if (matches[current]) revealPos(editor.view, matches[current].from);
  const look = (frames: number) => requestAnimationFrame(() => {
    if (editor.isDestroyed) return; // the note closed within the frame
    const el = editor.view.dom.querySelector('.find-match--current');
    if (el && frames > 0 && el.getClientRects().length === 0) look(frames - 1);
    else showMatch(el);
  });
  look(OPENING_FRAMES);
}

/**
 * Find in the open page: ⌘F. The note's words, which can be replaced, and those around it: the title, the properties,
 * the live transcript, the summary. Enter and ⇧Enter step through the matches in page order, Esc closes.
 */
export function FindBar({ editor, focusSignal, onClose }: Props): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(() => {
    // A selection on one line is what the person wants to find.
    const { from, to, empty } = editor.state.selection;
    const picked = empty ? '' : editor.state.doc.textBetween(from, to, '\n');
    return picked.includes('\n') ? '' : picked;
  });
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState('');
  // Re-render on every editor transaction: the count and the highlight follow edits.
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    editor.on('transaction', bump);
    return () => { editor.off('transaction', bump); };
  }, [editor]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  // The query drives the highlight; it starts from the match nearest the cursor.
  useEffect(() => {
    setFind(editor, { query });
    setFind(editor, { current: matchFrom(findState(editor.state).matches, editor.state.selection.from) });
    if (findState(editor.state).matches.length > 0) revealCurrent(editor);
  }, [editor, query]);

  // Closing (or leaving the note) clears the highlight.
  useEffect(() => () => { if (!editor.isDestroyed) setFind(editor, { query: '' }); }, [editor]);

  const { matches, current } = findState(editor.state);
  /** The highlighted match when it is one around the note; null: it is the note's own. */
  const [aside, setAside] = useState<Range | null>(null);
  const page = usePageMatches(editor, query, aside);
  const count = matches.length + page.ranges.length;
  const inNote = page.current === null && matches.length > 0;
  const index = page.current === null ? page.before + current : page.current < page.before ? page.current : page.current + matches.length;
  const step = (by: number) => {
    if (count === 0) return;
    const to = (index + by + count) % count;
    const own = to - page.before;
    if (own >= 0 && own < matches.length) {
      setAside(null);
      setFind(editor, { current: own });
      revealCurrent(editor);
      return;
    }
    const next = page.ranges[own < 0 ? to : to - matches.length];
    setAside(next);
    showMatch(next.startContainer.parentElement);
  };
  const close = () => {
    const m = inNote ? matches[current] : undefined;
    onClose();
    // Back in the note at the match, as after a browser's find; a match around the note stays in sight.
    if (m) editor.chain().focus().setTextSelection(m).run();
    else editor.commands.focus(null, { scrollIntoView: page.current === null });
  };
  const onFindKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  const replace = () => {
    if (!inNote) return;
    replaceCurrent(editor, replacement);
    revealCurrent(editor);
  };
  const onReplaceKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); replace(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  const status = !query || !page.isRead ? '' : count === 0 ? 'No results' : `${index + 1} of ${count}`;
  return (
    <div className="doc-find" role="search" aria-label="Find in page" data-aside={inNote ? undefined : ''}>
      <div className="doc-find__bar">
        <div className="doc-find__row">
          <IconButton size="sm" label={replacing ? 'Hide replace' : 'Replace…'} aria-expanded={replacing} onClick={() => setReplacing((r) => !r)}>
            {replacing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </IconButton>
          <Input
            size="sm"
            ref={inputRef}
            leadingIcon={<Search />}
            aria-label="Find in page"
            placeholder="Find in page"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setAside(null); }}
            onKeyDown={onFindKey}
          />
          <span className="doc-find__count" aria-live="polite">{status}</span>
          <IconButton size="sm" label="Previous match" disabled={count === 0} onClick={() => step(-1)}><ArrowUp size={14} /></IconButton>
          <IconButton size="sm" label="Next match" disabled={count === 0} onClick={() => step(1)}><ArrowDown size={14} /></IconButton>
          <IconButton size="sm" label="Close find" onClick={close}><X size={14} /></IconButton>
        </div>
        {replacing && (
          <div className="doc-find__row doc-find__row--replace">
            <Input
              size="sm"
              aria-label="Replace with"
              placeholder="Replace with"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={onReplaceKey}
            />
            <Button variant="secondary" size="sm" disabled={!inNote} onClick={replace}>Replace</Button>
            <Button variant="ghost" size="sm" disabled={matches.length === 0} onClick={() => replaceAll(editor, replacement)}>Replace all</Button>
          </div>
        )}
      </div>
    </div>
  );
}
