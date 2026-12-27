import { useRef, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from '../../hooks/useSidebarWidth';

const STEP = 16;
/** Dragged left of this, the sidebar snaps shut; dragged back past it, it opens again. */
export const SIDEBAR_SHUT = 140;

interface Props {
  width: number;
  onResize: (width: number) => void;
  hidden?: boolean;
  onHide?: (hidden: boolean) => void;
}

/**
 * The sidebar's right edge (WAI-ARIA window splitter): drag it, or focus it and use the arrows,
 * Home and End. A double click puts the default width back. Dragged far enough left, it hides the sidebar.
 */
export function SidebarResizer({ width, onResize, hidden = false, onHide }: Props): ReactElement {
  const drag = useRef<{ x: number; w: number } | null>(null);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, w: width };
    document.documentElement.dataset.resizing = '';
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const next = drag.current.w + e.clientX - drag.current.x;
    const shut = next < SIDEBAR_SHUT;
    if (onHide && shut !== hidden) onHide(shut);
    // Shut, it keeps the width it had, so it comes back as it was.
    onResize(shut ? drag.current.w : next);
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
      tabIndex={hidden ? -1 : 0}
      aria-hidden={hidden || undefined}
      className={`app-resizer${hidden ? ' is-hidden' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onResize(SIDEBAR_DEFAULT)}
    />
  );
}
