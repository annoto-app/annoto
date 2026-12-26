import { play, still } from './motion';

/**
 * Things that change place on the page: rows that close a gap, sort, or go to another list. Each wears `data-move`
 * with a name of its own; `placesOf` notes where they are before a change and `moveFrom` slides them from there.
 * The page is already in its new state when they move, so nothing waits, and a second change starts from where they
 * are on screen.
 */

interface Place {
  el: HTMLElement;
  box: DOMRect;
  /** Its list and its width there, for the picture that fades once it is gone. */
  parent: Element;
  width: number;
}
export type Places = ReadonlyMap<string, Place>;

const NAMED = '[data-move]';
/** Runs under way, to take over from when the next change comes. */
const running = new WeakMap<Element, Animation>();
/** Rows whose leaving is already drawn: two lists can report the same change. */
const left = new WeakSet<Element>();

const named = (root: Element): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(NAMED)];
const onScreen = (b: DOMRect): boolean => b.height > 1 && b.bottom > 0 && b.top < window.innerHeight;
/** Screen pixels to a CSS pixel here: the Home is drawn 12% larger (`zoom`), and what we write is scaled again. */
const scaleOf = (el: HTMLElement, box: DOMRect): number => (el.offsetWidth ? box.width / el.offsetWidth : 1);

export function placesOf(root: Element): Places {
  return new Map(named(root).map((el) => [el.dataset.move!, { el, box: el.getBoundingClientRect(), parent: el.parentElement!, width: el.offsetWidth }]));
}

export function moveFrom(root: Element, was: Places): void {
  const now = named(root);
  for (const el of now) running.get(el)?.cancel();
  // Every measure first, then every animation: the page is laid out once.
  const boxes = new Map(now.map((el) => [el, el.getBoundingClientRect()]));
  const gone = [...was].filter(([name]) => !now.some((el) => el.dataset.move === name)).map(([, place]) => place);

  const shift = (el: Element | null | undefined): { x: number; y: number } => {
    const to = el && boxes.get(el as HTMLElement);
    const from = to && was.get((el as HTMLElement).dataset.move!)?.box;
    return from && to ? { x: from.left - to.left, y: from.top - to.top } : { x: 0, y: 0 };
  };

  for (const el of now) {
    const to = boxes.get(el)!;
    const from = was.get(el.dataset.move!);
    // Folded away before it moved on (a ticked to-do): in its new place it is new.
    if (!from || from.box.height <= 1) {
      // Unless it comes in with an animation of its own (a toast).
      if (onScreen(to) && !el.getAnimations?.().length) play(el, [{ opacity: 0 }, { opacity: 1 }], 'enter');
      continue;
    }
    if (still() || !(onScreen(from.box) || onScreen(to))) continue;
    // A row inside a section that moves too is carried by it: only its own part is left to do.
    const own = shift(el);
    const carried = shift(el.parentElement?.closest(NAMED));
    const k = scaleOf(el, to);
    const [x, y] = [(own.x - carried.x) / k, (own.y - carried.y) / k];
    if (Math.hypot(x, y) < 1) continue;
    const run = play(el, [{ translate: `${x}px ${y}px` }, { translate: 'none' }], 'move');
    if (run) running.set(el, run);
  }

  for (const place of gone) fadeOut(root, place);
}

/** A row that left fades where it was, as a picture: the real one is gone, with its focus and its clicks. */
function fadeOut(root: Element, { el, box, parent, width }: Place): void {
  if (left.has(el) || !onScreen(box) || !('animate' in el)) return;
  left.add(el);
  const picture = el.cloneNode(true) as HTMLElement;
  for (const one of [picture, ...picture.querySelectorAll<HTMLElement>(NAMED)]) one.removeAttribute('data-move');
  picture.inert = true;
  picture.setAttribute('aria-hidden', 'true');
  // First in its list, so it is under the rows that come over it. Placed by measuring: whatever it hangs from, this holds.
  (parent.isConnected ? parent : root).prepend(picture);
  Object.assign(picture.style, { position: 'absolute', left: '0', top: '0', margin: '0', boxSizing: 'border-box', width: `${width}px`, pointerEvents: 'none' });
  const at = picture.getBoundingClientRect();
  const k = scaleOf(picture, at);
  picture.style.translate = `${(box.left - at.left) / k}px ${(box.top - at.top) / k}px`;
  const run = play(picture, [{ opacity: 1 }, { opacity: 0 }], 'exit', { fill: 'forwards' });
  if (!run) { picture.remove(); return; }
  run.onfinish = run.oncancel = () => picture.remove();
}
