import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement } from 'react';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { mapLines, type OutlineHeading } from '../../lib/editor/outline';
import { still } from '../../lib/motion/motion';

/** The strip fits in the page's own margin, so it never covers the text. */
export const NOTE_MAP_WIDTH = 28;
const MAX_LINES = 48;
/** Where a block lands when you go to it: the headings' scroll-margin-top. */
const LANDING_PX = 24;
/** Lines this far from the pointer still grow a little. */
const REACH_LINES = 4;

interface Props {
  editor: Editor;
  doc: PMNode;
  headings: OutlineHeading[];
  /** The section being read, as the outline marks it. */
  active: number;
  /** Empty space right of the text, in px: the map sits at its far end. */
  room: number;
  /** To a heading, with the cursor on it. */
  onJump: (section: number) => void;
}

/**
 * The outline where there is no room for words: a line per block at the pane's edge, longer for a heading, darker in
 * the section being read. Lines grow under the pointer and say their heading; a click goes there, a drag runs
 * through the note. The headings are buttons, for the keyboard and screen readers.
 */
export function NoteMap({ editor, doc, headings, active, room, onJump }: Props): ReactElement {
  const lines = useMemo(() => mapLines(doc, headings, MAX_LINES), [doc, headings]);
  const [hot, setHot] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  /** While the pointer is down: the scrolling pane, how far down it each line's block is, and if it moved. */
  const drag = useRef<{ pane: Element; tops: number[]; from: number; moved: boolean } | null>(null);

  // A scrollbar that floats over the page takes every press on the map: the map does its job. One with a place of its
  // own (a mouse, or the system's setting) is beside it, and stays.
  useLayoutEffect(() => {
    const pane = strip.current?.closest<HTMLElement>('.app-scroll');
    if (!pane || pane.offsetWidth > pane.clientWidth) return;
    pane.dataset.map = '';
    return () => { delete pane.dataset.map; };
  }, []);

  /** The place in the map at `y`, between two lines too: 2.5 is halfway from the third to the fourth. */
  const placeAt = (y: number): number => {
    const rows = [...strip.current!.children].map((el) => el.getBoundingClientRect());
    const [first, last] = [rows[0], rows[rows.length - 1]];
    const at = ((y - first.top - first.height / 2) / (last.top - first.top || 1)) * (rows.length - 1);
    return Math.max(0, Math.min(rows.length - 1, at));
  };
  /** How far down the page each block is. One hidden in a fold is where the one before it ends. */
  const topsIn = (pane: Element): number[] => {
    const zero = pane.getBoundingClientRect().top - pane.scrollTop + LANDING_PX;
    let last = 0;
    return lines.map(({ pos }) => {
      const el = editor.view.nodeDOM(pos);
      const box = el instanceof HTMLElement && el.offsetParent ? el.getBoundingClientRect() : null;
      return (last = box ? box.top - zero : last);
    });
  };

  const press = (e: PointerEvent) => {
    const pane = strip.current?.closest('.app-scroll');
    if (e.button !== 0 || !pane) return;
    e.preventDefault(); // the selection in the note stays as it is
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { pane, tops: topsIn(pane), from: e.clientY, moved: false };
  };
  const move = (e: PointerEvent) => {
    const at = placeAt(e.clientY);
    setHot(Math.round(at));
    const run = drag.current;
    if (!run || (!run.moved && Math.abs(e.clientY - run.from) < 3)) return;
    run.moved = true;
    const [i, part] = [Math.floor(at), at % 1];
    run.pane.scrollTop = run.tops[i] + part * ((run.tops[i + 1] ?? run.tops[i]) - run.tops[i]);
  };
  const release = (e: PointerEvent) => {
    const run = drag.current;
    drag.current = null;
    if (!run || run.moved) return;
    const at = Math.round(placeAt(e.clientY));
    if (lines[at].heading) onJump(lines[at].section);
    else run.pane.scrollTo({ top: run.tops[at], behavior: still() ? 'auto' : 'smooth' });
  };
  const leave = () => { if (!drag.current) setHot(null); };

  return (
    <nav className="doc-map" aria-label="Outline" style={{ left: `calc(100% + ${room - NOTE_MAP_WIDTH}px)` }}>
      <div ref={strip} className="doc-map__lines" onPointerDown={press} onPointerMove={move} onPointerUp={release}
        onPointerCancel={() => { drag.current = null; setHot(null); }} onPointerLeave={leave}>
        {lines.map((line, i) => {
          const near = hot === null ? 0 : Math.max(0, 1 - Math.abs(i - hot) / REACH_LINES);
          const look = {
            className: line.heading ? 'doc-map__line doc-map__line--heading' : 'doc-map__line',
            'data-active': line.section === active || undefined,
            style: { '--_near': near } as CSSProperties,
          };
          const text = headings[line.section]?.text;
          const label = i === hot && text ? <span className="doc-map__label" aria-hidden="true">{text}</span> : null;
          return line.heading ? (
            <button key={i} type="button" {...look} aria-label={text} aria-current={line.section === active ? 'location' : undefined}
              onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHot(i); }}
              onBlur={() => setHot(null)}
              onClick={(e) => { if (e.detail === 0) onJump(line.section); }}>{label}</button>
          ) : <span key={i} {...look}>{label}</span>;
        })}
      </div>
    </nav>
  );
}
