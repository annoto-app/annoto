import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Kbd } from './Kbd';

/** Hover this long before a tooltip opens; a keyboard focus opens it at once. */
export const TOOLTIP_DELAY_MS = 500;
/** A tooltip that closed this recently lets the next one open at once, with no fade (moving along a toolbar). */
const WARM_MS = 400;
/** A focus this soon after a press came from the pointer, not the keyboard: no tooltip for it. */
const PRESS_FOCUS_MS = 600;
const GAP_PX = 6;
const EDGE_PX = 8;

if (typeof document !== 'undefined' && !document.getElementById('annoto-tooltip-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-tooltip-css';
  s.textContent = `
.an-tooltip { --_dy: 2px; position: fixed; top: 0; left: 0; z-index: var(--z-tooltip); display: inline-flex; align-items: center; gap: var(--space-2); width: max-content; max-width: 280px; padding: var(--space-1) var(--space-2); border-radius: var(--radius-md); background: var(--surface-raised); box-shadow: var(--shadow-popover); font: var(--type-caption); color: var(--text-primary); overflow-wrap: anywhere; text-wrap: pretty; pointer-events: none; opacity: 0; transform: translateY(var(--_dy)); transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out); }
.an-tooltip[data-side="top"] { --_dy: -2px; }
.an-tooltip[data-open] { opacity: 1; transform: none; }
.an-tooltip[data-instant] { transition: none; }
`;
  document.head.appendChild(s);
}

interface Tip {
  el: HTMLElement;
  text: string;
  kbd?: string;
  /** Above the element first (a toolbar over the text it acts on); otherwise below first. */
  above: boolean;
  instant: boolean;
}

const owner = (e: Event): HTMLElement | null => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tooltip]') : null);

/**
 * The app's one tooltip. Any element with `data-tooltip="Label"` (and optionally
 * `data-tooltip-kbd="⌘L"`, and `data-tooltip-side="top"` to prefer above) gets it: after a short hover, at once on keyboard focus, never on touch
 * or right after a click. It repeats the element's accessible name, so screen readers skip it.
 * Mount once, at the root.
 */
export function Tooltips(): ReactElement | null {
  const [tip, setTip] = useState<Tip | null>(null);
  const node = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: HTMLElement | null = null;
    let shown: HTMLElement | null = null;
    let closedAt = -Infinity;
    let pressedAt = -Infinity;

    const open = (el: HTMLElement, instant: boolean) => {
      clearTimeout(timer);
      pending = null;
      shown = el;
      setTip({ el, text: el.dataset.tooltip ?? '', kbd: el.dataset.tooltipKbd || undefined, above: el.dataset.tooltipSide === 'top', instant });
    };
    const close = () => {
      clearTimeout(timer);
      pending = null;
      if (shown) closedAt = Date.now();
      shown = null;
      setTip(null);
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons) return; // held: a drag, not a question
      const el = owner(e);
      if (!el || el === shown || el === pending) return;
      if (shown || Date.now() - closedAt < WARM_MS) { open(el, true); return; }
      clearTimeout(timer);
      pending = el;
      timer = setTimeout(() => open(el, false), TOOLTIP_DELAY_MS);
    };
    const onOut = (e: PointerEvent) => {
      const el = owner(e);
      if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return;
      if (el === shown || el === pending) close();
    };
    const onDown = () => { pressedAt = Date.now(); close(); };
    const onFocusIn = (e: FocusEvent) => {
      const el = owner(e);
      if (el && Date.now() - pressedAt > PRESS_FOCUS_MS) open(el, true);
      else if (shown && !shown.isConnected) close(); // removed with its row: no focusout said so
    };
    const onFocusOut = (e: FocusEvent) => { if (owner(e) === shown) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('blur', close);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('blur', close);
    };
  }, []);

  // On the preferred side (below unless the element asks for above), the other one when there is no room;
  // kept inside the window.
  useLayoutEffect(() => {
    const n = node.current;
    if (!tip || !n) return;
    const r = tip.el.getBoundingClientRect();
    const t = n.getBoundingClientRect(); // also flushes the hidden style, so the fade starts from it
    const below = r.bottom + GAP_PX;
    const above = r.top - GAP_PX - t.height;
    const fitsBelow = below + t.height <= window.innerHeight - EDGE_PX;
    const top = tip.above ? (above >= EDGE_PX || !fitsBelow ? above : below) : (fitsBelow ? below : above);
    const left = Math.min(Math.max(r.left + r.width / 2 - t.width / 2, EDGE_PX), window.innerWidth - t.width - EDGE_PX);
    n.style.left = `${Math.round(left)}px`;
    n.style.top = `${Math.round(top)}px`;
    n.dataset.side = top < r.top ? 'top' : 'bottom';
    n.dataset.open = '';
  }, [tip]);

  if (!tip || !tip.text) return null;
  return createPortal(
    <div ref={node} className="an-tooltip" aria-hidden="true" data-instant={tip.instant ? '' : undefined}>
      {tip.text}
      {tip.kbd ? <Kbd size="sm">{tip.kbd}</Kbd> : null}
    </div>,
    document.body,
  );
}
