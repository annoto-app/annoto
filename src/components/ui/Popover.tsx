import { useEffect, useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isPhone } from '../../hooks/usePhone';

interface PopoverProps {
  /** What it is for, to screen readers. */
  label: string;
  /** Closed by Esc (`refocus`: the focus goes back to what opened it) or by a click, a Tab or a scroll elsewhere. */
  onClose: (refocus: boolean) => void;
  /** Which edges line up with the control: `end` for one near the window's right side. @default "start" */
  align?: 'start' | 'end';
  children: ReactNode;
}

const EDGE_PX = 8;
/** --popover-offset, for a panel placed by script. */
const GAP_PX = 6;

interface Box { left: number; right: number; top: number; bottom: number }

/** Where a panel goes for the control at `at`: under it, over it when only that fits, and always inside the window. */
export function placeAt(at: Box, panel: { width: number; height: number }, win: { width: number; height: number }, align: 'start' | 'end'): { left: number; top: number; side: 'top' | 'bottom' } {
  const below = at.bottom + GAP_PX;
  const above = at.top - GAP_PX - panel.height;
  const fits = below + panel.height <= win.height - EDGE_PX;
  const side = fits || above < EDGE_PX ? 'bottom' : 'top';
  const top = side === 'top' ? above : Math.max(EDGE_PX, Math.min(below, win.height - EDGE_PX - panel.height));
  const wanted = align === 'end' ? at.right - panel.width : at.left;
  return { left: Math.max(EDGE_PX, Math.min(wanted, win.width - EDGE_PX - panel.width)), top, side };
}

/**
 * A panel for the control right before it in the page. Drawn on the body, so a scrolling or clipping parent neither
 * cuts it off nor moves when it takes the focus; surface, layer and entrance are every menu's (app.css, "Menus & popovers").
 */
export function Popover({ label, onClose, align = 'start', children }: PopoverProps): ReactElement {
  const marker = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useLayoutEffect(() => {
    const el = panel.current;
    const control = marker.current?.previousElementSibling;
    if (!el || !control) return;
    const { left, top, side } = placeAt(control.getBoundingClientRect(), { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, align);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.dataset.side = side;
    // On a phone no field takes the focus by itself: its keyboard would cover the choices.
    if (isPhone()) el.focus({ preventScroll: true });
  }, [align]);

  useEffect(() => {
    // The control that opened it counts as inside, with its name: a click there is its own to answer.
    const root = () => marker.current?.closest('[data-popover-root]') ?? marker.current?.parentElement;
    const outside = (node: EventTarget | null) => node instanceof Node && !panel.current?.contains(node) && !root()?.contains(node);
    const leave = (e: Event) => { if (outside(e.target)) close.current(false); };
    // It stays where it was placed: a resize, or a scroll that moves its control, closes it rather than leave it adrift.
    // On a phone it is a sheet at the bottom, and opening the keyboard scrolls and resizes.
    const adrift = (e: Event) => { if (!isPhone() && (!(e.target instanceof Node) || e.target.contains(marker.current))) close.current(false); };
    document.addEventListener('mousedown', leave);
    document.addEventListener('focusin', leave);
    window.addEventListener('scroll', adrift, true);
    window.addEventListener('resize', adrift);
    return () => {
      document.removeEventListener('mousedown', leave);
      document.removeEventListener('focusin', leave);
      window.removeEventListener('scroll', adrift, true);
      window.removeEventListener('resize', adrift);
    };
  }, []);

  return (
    <>
      <span ref={marker} hidden />
      {createPortal(
        // Portals still bubble to where they are written: a click in here is not a click on the row.
        <div ref={panel} className="an-pop" data-align={align} role="dialog" aria-label={label} tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation(); // an Esc that closes the panel does not also close what is behind it
            onClose(true);
          }}>
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
