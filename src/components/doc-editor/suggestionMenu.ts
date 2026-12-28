import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { isPhone } from '../../hooks/usePhone';
import { liftLine } from '../../lib/phone/caret';

export type FloatingMenu = HTMLDivElement;

interface MenuSteps<Row, Picked> {
  onStart: (props: SuggestionProps<Row, Picked>) => void;
  onUpdate: (props: SuggestionProps<Row, Picked>) => void;
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
  onExit: () => void;
}

/**
 * TipTap calls a menu once before its rows are there, with none, at every letter. The menu waits for the rows: it
 * opens with them, and keeps the ones it shows while the next load, so it never flashes empty nor lets ↵ through.
 */
export function onceLoaded<Row, Picked>(menu: MenuSteps<Row, Picked>): MenuSteps<Row, Picked> {
  let isOpen = false;
  const show = (props: SuggestionProps<Row, Picked>) => {
    if (props.loading) return;
    if (isOpen) return menu.onUpdate(props);
    isOpen = true;
    menu.onStart(props);
  };
  const onExit = () => {
    isOpen = false;
    menu.onExit();
  };
  return { ...menu, onStart: show, onUpdate: show, onExit };
}

/** Breathing room kept between a floating menu and the window edge. */
const EDGE_GAP = 8;
/** The gap between a menu and what opened it: --popover-offset, for menus placed by script. */
export const POPOVER_OFFSET_PX = 6;

/**
 * Position a floating suggestion menu under the caret rect — or above it when
 * there's no room below — and keep it inside the window horizontally. The fit
 * is re-checked next frame, once the menu's React content has rendered. No-ops
 * when the rect is unavailable (e.g. jsdom, where `clientRect` may return null).
 */
export function positionMenu(menu: FloatingMenu, clientRect: () => DOMRect | null): void {
  const rect = clientRect();
  if (!rect) return;
  if (isPhone()) { // held above the keyboard by styles/phone.css: the line comes up over it
    requestAnimationFrame(() => {
      const line = menu.isConnected && clientRect();
      if (line) liftLine(document.querySelector('.app-pane .app-scroll'), line.bottom, menu);
    });
    return;
  }
  const place = () => {
    // The container is 0×0 — the menu inside it is absolutely positioned.
    const content = menu.querySelector<HTMLElement>('.slash-menu, .wikilink-suggest') ?? menu;
    const { width, height } = content.getBoundingClientRect();
    const below = rect.bottom + POPOVER_OFFSET_PX;
    const above = rect.top - height - POPOVER_OFFSET_PX;
    const fitsBelow = below + height <= window.innerHeight - EDGE_GAP;
    const top = fitsBelow || above < EDGE_GAP ? below : above;
    menu.dataset.side = top === below ? 'bottom' : 'top'; // which way a click-opened one grows from
    const left = Math.max(EDGE_GAP, Math.min(rect.left, window.innerWidth - width - EDGE_GAP));
    menu.style.left = `${left}px`;
    menu.style.top = `${top + window.scrollY}px`;
  };
  place();
  requestAnimationFrame(place);
}

/** Open a submenu to the left of its row when it would overflow the right
 *  edge, and lift it when it would overflow the bottom. */
export function fitSubmenu(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove('doc-slash-menu--left');
  el.style.transform = '';
  const r = el.getBoundingClientRect();
  if (r.right > window.innerWidth - EDGE_GAP) el.classList.add('doc-slash-menu--left');
  const overflow = r.bottom - (window.innerHeight - EDGE_GAP);
  if (overflow > 0) el.style.transform = `translateY(${-Math.min(overflow, r.top - EDGE_GAP)}px)`;
}
