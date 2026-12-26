import { useEffect, useRef, useState } from 'react';

/** Rest on a link this long and it opens: longer than passing over it on the way somewhere. */
export const PEEK_DELAY_MS = 500;
/** Time to cross the gap from the link to its card. */
export const LEAVE_MS = 180;
/** A card that closed this recently lets the next link open its own at once. */
const WARM_MS = 300;
/** A focus this soon after a press came from the pointer, not the keyboard. */
const PRESS_FOCUS_MS = 600;

export interface HoveredLink { id: string; el: HTMLElement }

const linkOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-peek]') : null);

/**
 * The link the pointer rests on, or the keyboard is on: any element with `data-peek="<object id>"`. It stays while the
 * pointer is on the link or on `card`, and goes with a press, a key, a scroll or the window losing focus. Never on touch.
 */
export function useLinkHover(card: { current: HTMLElement | null }): { link: HoveredLink | null; close: () => void } {
  const [link, setLink] = useState<HoveredLink | null>(null);
  const closeRef = useRef(() => {});

  useEffect(() => {
    let opening: ReturnType<typeof setTimeout> | undefined;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    let shown: HTMLElement | null = null;
    let waiting: HTMLElement | null = null;
    let closedAt = -Infinity;
    let pressedAt = -Infinity;
    const onCard = (t: EventTarget | null) => t instanceof Node && !!card.current?.contains(t);

    const open = (el: HTMLElement) => {
      waiting = null;
      if (!el.isConnected || !el.dataset.peek) return;
      shown = el;
      setLink({ id: el.dataset.peek, el });
    };
    const close = () => {
      clearTimeout(opening);
      clearTimeout(leaving);
      waiting = null;
      if (shown) closedAt = Date.now();
      shown = null;
      setLink(null);
    };
    closeRef.current = close;

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons !== 0) return;
      if (onCard(e.target)) { clearTimeout(leaving); return; }
      const el = linkOf(e.target);
      if (el === shown) { clearTimeout(leaving); if (el) return; }
      if (!el || el === waiting) return;
      clearTimeout(opening);
      clearTimeout(leaving);
      if (shown || Date.now() - closedAt < WARM_MS) { open(el); return; }
      waiting = el;
      opening = setTimeout(() => open(el), PEEK_DELAY_MS);
    };
    const onOut = (e: PointerEvent) => {
      const from = linkOf(e.target);
      if (from && from === waiting && !(e.relatedTarget instanceof Node && from.contains(e.relatedTarget))) {
        clearTimeout(opening);
        waiting = null;
      }
      const stays = linkOf(e.relatedTarget) === shown || onCard(e.relatedTarget);
      if (shown && !stays && (from === shown || onCard(e.target))) {
        clearTimeout(leaving);
        leaving = setTimeout(close, LEAVE_MS);
      }
    };
    const onDown = (e: PointerEvent) => { pressedAt = Date.now(); if (!onCard(e.target)) close(); };
    const onFocusIn = (e: FocusEvent) => {
      const el = linkOf(e.target);
      if (!el) { if (shown && !onCard(e.target)) close(); return; }
      if (Date.now() - pressedAt < PRESS_FOCUS_MS) return;
      clearTimeout(opening);
      waiting = el;
      opening = setTimeout(() => open(el), PEEK_DELAY_MS);
    };
    // Typing, Tab, Esc: the card is in the way.
    const onKey = () => close();
    const onScroll = (e: Event) => { if (!onCard(e.target)) close(); };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', close);
    return () => {
      clearTimeout(opening);
      clearTimeout(leaving);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', close);
    };
  }, [card]);

  return { link, close: () => closeRef.current() };
}
