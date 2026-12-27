import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { isHidden } from '../../lib/editor/folding';
import { docOutline, type OutlineHeading } from '../../lib/editor/outline';
import { still } from '../../lib/motion/motion';
import { NOTE_MAP_WIDTH, NoteMap } from './NoteMap';

/** Fewer headings than this and the note is short enough to read without one. */
const MIN_HEADINGS = 3;
/** Space between the text column and the outline, and between the outline and the pane's edge. */
const GAP_START = 32;
const GAP_END = 20;
const MAX_WIDTH = 220;
/** Narrower than this, headings wrap too much to read: the outline becomes a map of lines. */
const MIN_WIDTH = 120;
/** A heading above this share of the pane's height is the section being read. */
const READING_LINE = 0.3;

/**
 * The note's headings in the empty space right of the text, for long notes: click one to jump there
 * (the cursor lands on it), the section being read is marked as you scroll. With no room for the words it is
 * a map of lines at the pane's edge (NoteMap). Hidden when the note has fewer than three headings.
 */
export function NoteOutline({ editor, container }: { editor: Editor; container: RefObject<HTMLElement | null> }): ReactElement | null {
  const doc = useEditorState({ editor, selector: ({ editor: e }) => e.state.doc, equalityFn: Object.is });
  const headings = useMemo(() => docOutline(doc), [doc]);
  /** Empty space right of the text; null until it is measured. */
  const [room, setRoom] = useState<number | null>(null);
  const [active, setActive] = useState(-1);
  /** The heading last clicked here. It stays marked on the way to it, then for as long as it is above the reading line. */
  const jumped = useRef<{ el: HTMLElement; onTheWay: boolean } | null>(null);
  const shown = headings.length >= MIN_HEADINGS;

  // Room right of the text column, up to the scrolling pane's edge (its scrollbar excluded), or up to the right
  // column of a Meeting note.
  useEffect(() => {
    const column = container.current;
    const pane = column?.closest('.app-scroll');
    if (!column || !pane) return;
    const measure = () => {
      const { right } = column.getBoundingClientRect();
      const gap = (column.closest('.day-grid > .meeting-grid__col')?.getBoundingClientRect().right ?? right) - right;
      setRoom(Math.floor(gap >= NOTE_MAP_WIDTH ? gap : pane.getBoundingClientRect().left + pane.clientWidth - right));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(pane);
    watch.observe(column);
    return () => watch.disconnect();
  }, [container]);

  // The section being read: the last heading above the reading line. Over the note's last screenful the line goes
  // down to the pane's bottom, so the headings that can't scroll up to it get their turn too.
  useEffect(() => {
    const column = container.current;
    const pane = column?.closest('.app-scroll');
    if (!column || !pane || !shown) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = pane.getBoundingClientRect().top;
      const furthest = pane.scrollHeight - pane.clientHeight;
      const lastScreen = Math.min(furthest, pane.clientHeight);
      const end = lastScreen > 0 ? Math.max(0, 1 - (furthest - pane.scrollTop) / lastScreen) : 0;
      const line = top + pane.clientHeight * (READING_LINE + (1 - READING_LINE) * end);
      let at = -1;
      for (const [i, h] of headings.entries()) {
        if (isHidden(editor.state, h.pos)) continue; // folded: not laid out, it would measure 0
        const el = editor.view.nodeDOM(h.pos);
        if (!(el instanceof HTMLElement) || el.getBoundingClientRect().top > line) break;
        at = i;
      }
      const jump = jumped.current;
      if (jump) {
        const y = jump.el.getBoundingClientRect().top;
        const there = y >= top && y <= line;
        const i = there || jump.onTheWay ? headings.findIndex((h) => editor.view.nodeDOM(h.pos) === jump.el) : -1;
        jumped.current = i < 0 ? null : { ...jump, onTheWay: !there };
        if (i >= 0) at = i;
      }
      setActive(at);
    };
    const schedule = () => { frame ||= requestAnimationFrame(update); };
    // The person moves before the page got there: it is no longer on its way.
    const letGo = () => { if (jumped.current) jumped.current = { ...jumped.current, onTheWay: false }; };
    schedule();
    pane.addEventListener('scroll', schedule, { passive: true });
    pane.addEventListener('wheel', letGo, { passive: true });
    window.addEventListener('pointerdown', letGo);
    window.addEventListener('keydown', letGo);
    // A fold, a picture that arrives: the headings move without a scroll.
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    watch?.observe(column);
    return () => {
      cancelAnimationFrame(frame);
      pane.removeEventListener('scroll', schedule);
      pane.removeEventListener('wheel', letGo);
      window.removeEventListener('pointerdown', letGo);
      window.removeEventListener('keydown', letGo);
      watch?.disconnect();
    };
  }, [editor, headings, shown, container]);

  // One marker slides from section to section. It fades in where it first belongs, never from the top of the list.
  const list = useRef<HTMLUListElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const width = Math.min(MAX_WIDTH, (room ?? 0) - GAP_START - GAP_END);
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

  if (!shown || room === null) return null;

  const jump = (h: OutlineHeading, i: number) => {
    // The cursor goes to the heading, so the keyboard carries on from there.
    editor.chain().setTextSelection(h.pos + 1).focus(undefined, { scrollIntoView: false }).run();
    const el = editor.view.nodeDOM(h.pos);
    if (!(el instanceof HTMLElement)) return;
    el.scrollIntoView?.({ block: 'start', behavior: still() ? 'auto' : 'smooth' });
    jumped.current = { el, onTheWay: true };
    setActive(i);
  };
  if (!visible) return <NoteMap editor={editor} doc={doc} headings={headings} active={active} room={room} onJump={(i) => jump(headings[i], i)} />;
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
