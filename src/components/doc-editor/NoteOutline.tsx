import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { docOutline, type OutlineHeading } from '../../lib/editor/outline';

/** Fewer headings than this and the note is short enough to read without one. */
const MIN_HEADINGS = 3;
/** Space between the text column and the outline, and between the outline and the pane's edge. */
const GAP_START = 32;
const GAP_END = 20;
const MAX_WIDTH = 220;
/** Narrower than this, headings wrap too much to read: the outline hides. */
const MIN_WIDTH = 120;
/** A heading above this share of the pane's height is the section being read. */
const READING_LINE = 0.3;

/**
 * The note's headings in the empty space right of the text, for long notes: click one to jump there
 * (the cursor lands on it), the section being read is marked as you scroll. Hidden when the pane
 * has no room beside the text or the note has fewer than three headings.
 */
export function NoteOutline({ editor, container }: { editor: Editor; container: RefObject<HTMLElement | null> }): ReactElement | null {
  const doc = useEditorState({ editor, selector: ({ editor: e }) => e.state.doc, equalityFn: Object.is });
  const headings = useMemo(() => docOutline(doc), [doc]);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(-1);
  /** The heading last jumped to from the outline, -1 once you scroll back up. */
  const jumped = useRef(-1);
  const shown = headings.length >= MIN_HEADINGS;

  // Room right of the text column, up to the scrolling pane's edge (its scrollbar excluded).
  useEffect(() => {
    const column = container.current;
    const pane = column?.closest('.app-scroll');
    if (!column || !pane) return;
    const measure = () => {
      const room = pane.getBoundingClientRect().left + pane.clientWidth - column.getBoundingClientRect().right;
      setWidth(Math.min(MAX_WIDTH, Math.floor(room - GAP_START - GAP_END)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(pane);
    watch.observe(column);
    return () => watch.disconnect();
  }, [container]);

  // The section being read: the last heading above the reading line. Near the note's end a heading
  // can't scroll up to that line, so the one just jumped to stays marked until you scroll back up.
  useEffect(() => {
    const pane = container.current?.closest('.app-scroll');
    if (!pane || !shown) return;
    let frame = 0;
    let lastTop = pane.scrollTop;
    const update = () => {
      frame = 0;
      const line = pane.getBoundingClientRect().top + pane.clientHeight * READING_LINE;
      let at = -1;
      for (const [i, h] of headings.entries()) {
        const el = editor.view.nodeDOM(h.pos);
        if (!(el instanceof HTMLElement) || el.getBoundingClientRect().top > line) break;
        at = i;
      }
      const atEnd = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2;
      if (pane.scrollTop < lastTop && !atEnd) jumped.current = -1;
      lastTop = pane.scrollTop;
      setActive(atEnd && jumped.current > at ? jumped.current : at);
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    update();
    pane.addEventListener('scroll', onScroll, { passive: true });
    return () => { pane.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [editor, headings, shown, container]);

  // One marker slides from section to section. It fades in where it first belongs, never from the top of the list.
  const list = useRef<HTMLUListElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const visible = shown && width >= MIN_WIDTH;
  useLayoutEffect(() => {
    const mark = marker.current;
    const item = list.current?.querySelectorAll<HTMLElement>('.doc-outline__item')[active];
    if (!mark) return;
    if (!item) { mark.classList.remove('is-on'); return; }
    const top = list.current!.offsetTop + item.offsetTop;
    mark.style.translate = `0 ${top}px`;
    mark.style.height = `${item.offsetHeight}px`;
    if (!mark.classList.contains('is-on')) void mark.offsetHeight; // placed first, then its motion turns on
    mark.classList.add('is-on');
    // A long outline scrolls on its own: the section being read stays in sight.
    const panel = list.current!.parentElement!;
    if (top < panel.scrollTop) panel.scrollTop = top;
    else if (top + item.offsetHeight > panel.scrollTop + panel.clientHeight) panel.scrollTop = top + item.offsetHeight - panel.clientHeight;
  }, [active, headings, width, visible]);

  if (!visible) return null;

  const jump = (h: OutlineHeading, i: number) => {
    // The cursor goes to the heading, so the keyboard carries on from there.
    editor.chain().setTextSelection(h.pos + 1).focus(undefined, { scrollIntoView: false }).run();
    const el = editor.view.nodeDOM(h.pos);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (el instanceof HTMLElement) el.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' });
    jumped.current = i;
    setActive(i);
  };
  const top = Math.min(...headings.map((h) => h.level));
  return (
    <nav className="doc-outline" aria-label="Outline" style={{ left: `calc(100% + ${GAP_START}px)`, width }}>
      <div className="doc-outline__panel">
        <p className="doc-outline__title" aria-hidden="true">Outline</p>
        <span ref={marker} className="doc-outline__marker" aria-hidden="true" />
        <ul ref={list}>
          {headings.map((h, i) => (
            <li key={i}>
              <button
                type="button"
                className="doc-outline__item"
                style={{ paddingLeft: 10 + (h.level - top) * 12 }}
                aria-current={i === active ? 'location' : undefined}
                onClick={() => jump(h, i)}
              >
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
