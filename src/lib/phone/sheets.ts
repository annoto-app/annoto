import { usedPointer } from '../inputModality';
import { play, still } from '../motion/motion';

/**
 * What opens over a page from one of its controls: a menu, a panel. On a phone each comes up from the bottom as a
 * sheet (styles/phone.css has the same list), and leaves the way a finger pushes it.
 */
const MENUS = ':is(.an-more__pop, .an-pop, .home-menu, .qb-pop, .type-picker, .block-menu, .bk-pop)';
const SHEETS = `:is(${MENUS}, .an-dialog)`;

const OUT_MS = 240;
/** A finger that moved less than this is still a tap. */
const SLOP_PX = 4;
/** Let go past this share of its height, or thrown faster than this, a sheet leaves. */
const LEAVES_AT = 0.3;
const THROWN_PX_MS = 0.5;

const at = (y: string): Keyframe => ({ transform: `translateY(${y})` });

/** The sheet in front, if one is open. */
export const topSheet = (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>(MENUS)].at(-1) ?? null;

const letGo = ({ style }: HTMLElement) => { style.transform = ''; style.transition = ''; };

/** Slides a sheet out from where the finger left it, then closes it: each of them closes on Esc, whatever draws it. */
export function closeSheet(sheet: HTMLElement, from = 0): void {
  const close = () => {
    sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    usedPointer(); // that key was a finger
  };
  const out = still() ? null : play(sheet, [at(`${from}px`), at('110%')], 'exit', { duration: OUT_MS, fill: 'forwards' });
  letGo(sheet);
  if (!out) { close(); return; }
  out.finished.then(() => {
    close();
    // One that stays open (a dialog with work under way) comes back.
    requestAnimationFrame(() => out.cancel());
  }, () => {});
}

/** Whether what the finger is on, inside the sheet, has scrolled: then the finger scrolls it back first. */
function isScrolled(from: Element, sheet: Element): boolean {
  for (let el: Element | null = from; el; el = el === sheet ? null : el.parentElement) if (el.scrollTop > 0) return true;
  return false;
}

/** Lets a finger pull a sheet down, until the returned function is called. */
export function dragSheets(): () => void {
  let drag: { sheet: HTMLElement; x: number; y: number; since: number; dy: number; on: boolean } | null = null;

  const start = (e: TouchEvent) => {
    const from = e.target instanceof Element ? e.target : null;
    const sheet = from?.closest<HTMLElement>(SHEETS);
    const { clientX: x, clientY: y } = e.touches[0];
    // In a field a finger moves the caret.
    const pulls = from && sheet && e.touches.length === 1 && !from.closest('input, textarea, [contenteditable="true"]') && !isScrolled(from, sheet);
    drag = pulls ? { sheet, x, y, since: e.timeStamp, dy: 0, on: false } : null;
  };
  const move = (e: TouchEvent) => {
    if (!drag) return;
    const dy = e.touches[0].clientY - drag.y;
    const dx = Math.abs(e.touches[0].clientX - drag.x);
    if (!drag.on && Math.max(Math.abs(dy), dx) < SLOP_PX) return;
    if (!drag.on && dy <= dx) { drag = null; return; } // up, or across: a scroll
    e.preventDefault();
    drag.sheet.style.transition = 'none';
    drag = { ...drag, on: true, dy: Math.max(0, dy) };
    drag.sheet.style.transform = `translateY(${drag.dy}px)`;
  };
  const end = (e: TouchEvent) => {
    const pulled = drag;
    drag = null;
    if (!pulled?.on) return;
    const { sheet, dy, since } = pulled;
    if (dy > sheet.offsetHeight * LEAVES_AT || dy / Math.max(1, e.timeStamp - since) > THROWN_PX_MS) { closeSheet(sheet, dy); return; }
    letGo(sheet);
    if (!still()) play(sheet, [at(`${dy}px`), at('0')], 'settle');
  };
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
  return () => {
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
  };
}
