import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { Editor } from '@tiptap/core';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Search, X } from '../../lib/icons/ui';
import { findState, matchFrom, replaceAll, replaceCurrent, setFind } from '../../lib/editor/findInDoc';
import { revealPos } from '../../lib/editor/folding';

interface Props {
  editor: Editor;
  /** Asked again while open (⌘F a second time): select the query to type over it. */
  focusSignal: number;
  onClose: () => void;
}

/** Brings the highlighted match into view, after the decorations drew it. A folded section around it opens. */
function revealCurrent(editor: Editor) {
  const { matches, current } = findState(editor.state);
  if (matches[current]) revealPos(editor.view, matches[current].from);
  requestAnimationFrame(() => {
    if (editor.isDestroyed) return; // the note closed within the frame
    const el = editor.view.dom.querySelector('.find-match--current');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  });
}

/** Find (and replace) in the open note: ⌘F. Enter and ⇧Enter step through the matches, Esc closes. */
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
    revealCurrent(editor);
  }, [editor, query]);

  // Closing (or leaving the note) clears the highlight.
  useEffect(() => () => { if (!editor.isDestroyed) setFind(editor, { query: '' }); }, [editor]);

  const { matches, current } = findState(editor.state);
  const count = matches.length;
  const step = (by: number) => {
    if (count === 0) return;
    setFind(editor, { current: (current + by + count) % count });
    revealCurrent(editor);
  };
  const close = () => {
    const m = matches[current];
    onClose();
    // Back in the note at the match, as after a browser's find.
    if (m) editor.chain().focus().setTextSelection(m).run();
    else editor.commands.focus();
  };
  const onFindKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  const onReplaceKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); replaceCurrent(editor, replacement); revealCurrent(editor); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  const status = !query ? '' : count === 0 ? 'No results' : `${current + 1} of ${count}`;
  return (
    <div className="doc-find" role="search" aria-label="Find in note">
      <div className="doc-find__bar">
        <div className="doc-find__row">
          <IconButton size="sm" label={replacing ? 'Hide replace' : 'Replace…'} aria-expanded={replacing} onClick={() => setReplacing((r) => !r)}>
            {replacing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </IconButton>
          <span className="doc-find__field">
            <Search size={14} aria-hidden="true" />
            <input
              ref={inputRef}
              aria-label="Find in note"
              placeholder="Find in note"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onFindKey}
            />
          </span>
          <span className="doc-find__count" aria-live="polite">{status}</span>
          <IconButton size="sm" label="Previous match" disabled={count === 0} onClick={() => step(-1)}><ArrowUp size={14} /></IconButton>
          <IconButton size="sm" label="Next match" disabled={count === 0} onClick={() => step(1)}><ArrowDown size={14} /></IconButton>
          <IconButton size="sm" label="Close find" onClick={close}><X size={14} /></IconButton>
        </div>
        {replacing && (
          <div className="doc-find__row doc-find__row--replace">
            <span className="doc-find__field">
              <input
                aria-label="Replace with"
                placeholder="Replace with"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                onKeyDown={onReplaceKey}
              />
            </span>
            <Button variant="secondary" size="sm" disabled={count === 0} onClick={() => { replaceCurrent(editor, replacement); revealCurrent(editor); }}>Replace</Button>
            <Button variant="ghost" size="sm" disabled={count === 0} onClick={() => replaceAll(editor, replacement)}>Replace all</Button>
          </div>
        )}
      </div>
    </div>
  );
}
