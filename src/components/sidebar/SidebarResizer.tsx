import { useRef, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from '../../hooks/useSidebarWidth';

const STEP = 16;

interface Props { width: number; onResize: (width: number) => void }

/**
 * The sidebar's right edge (WAI-ARIA window splitter): drag it, or focus it and use the arrows,
 * Home and End. A double click puts the default width back.
 */
export function SidebarResizer({ width, onResize }: Props): ReactElement {
  const drag = useRef<{ x: number; w: number } | null>(null);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, w: width };
    document.documentElement.dataset.resizing = '';
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (drag.current) onResize(drag.current.w + e.clientX - drag.current.x);
  }
  function end() {
    drag.current = null;
    delete document.documentElement.dataset.resizing;
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = { ArrowLeft: width - STEP, ArrowRight: width + STEP, Home: SIDEBAR_MIN, End: SIDEBAR_MAX }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onResize(next);
  }

  return (
    <div
      role="separator"
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      tabIndex={0}
      className="app-resizer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onResize(SIDEBAR_DEFAULT)}
    />
  );
}
