import { play, still, type Motion } from './motion';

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
/** What a hand let go of, by name, until its list puts it in its new place. */
const dropped = new Map<string, { box: DOMRect; done: () => void }>();
/** How long it waits for that before it settles back. */
const DROP_WAIT_MS = 500;

/** Everything that wears a name, by it. One row can show twice (grouped by a label it has two of): the second is another. */
function named(root: Element): Map<string, HTMLElement> {
  const all = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>(NAMED)) {
    let name = el.dataset.move!;
    while (all.has(name)) name += ' again';
    all.set(name, el);
  }
  return all;
}
const onScreen = (b: DOMRect): boolean => b.height > 1 && b.bottom > 0 && b.top < window.innerHeight;
/** Screen pixels to a CSS pixel here: the Home is drawn 12% larger (`zoom`), and what we write is scaled again. */
const scaleOf = (el: HTMLElement, box: DOMRect): number => (el.offsetWidth ? box.width / el.offsetWidth : 1);

export function placesOf(root: Element): Places {
  return new Map([...named(root)].map(([name, el]) => [name, { el, box: el.getBoundingClientRect(), parent: el.parentElement!, width: el.offsetWidth }]));
}

/**
 * Draws `el` off its place by (x, y) screen pixels, and brings it home. `k` is its scaleOf, measured before anything
 * starts to move: a measure after a start makes the browser lay the page out again, for every row.
 */
function glide(el: HTMLElement, k: number, x: number, y: number, motion: Motion): boolean {
  if (still() || Math.hypot(x / k, y / k) < 1) return false;
  // What a hand let go of comes down over the rest, not between them.
  const over = motion === 'settle' ? { zIndex: 1 } : {};
  const run = play(el, [{ translate: `${x / k}px ${y / k}px`, ...over }, { translate: 'none', ...over }], motion);
  if (run) running.set(el, run);
  return run !== null;
}

/**
 * A hand let go of `el` with its picture at `box`. When a change is on its way (`moves`), it settles from there into
 * the place that change gives it; otherwise back into its own. `done` runs as it sets off: the picture's job is over.
 */
export function letGo(el: HTMLElement, box: DOMRect, moves: boolean, done: () => void): void {
  const name = el.dataset.move;
  const back = () => {
    done();
    const own = el.getBoundingClientRect();
    if (el.isConnected) glide(el, scaleOf(el, own), box.left - own.left, box.top - own.top, 'settle');
  };
  if (!moves || !name) { back(); return; }
  dropped.get(name)?.done(); // let go of again before the first change came: that picture's job is over
  const late = setTimeout(() => { if (dropped.delete(name)) back(); }, DROP_WAIT_MS);
  dropped.set(name, { box, done: () => { clearTimeout(late); done(); } });
}

export function moveFrom(root: Element, was: Places): void {
  const now = named(root);
  for (const el of now.values()) running.get(el)?.cancel();
  // Every measure first, then every animation: the page is laid out once.
  const boxes = new Map([...now].map(([name, el]) => {
    const to = el.getBoundingClientRect();
    return [el as Element, { name, to, k: scaleOf(el, to) }];
  }));
  const gone = [...was].filter(([name]) => !now.has(name)).map(([, place]) => place);
  const arrived: HTMLElement[] = [];
  let moved = false;

  const shift = (el: Element | null | undefined): { x: number; y: number } => {
    const at = el && boxes.get(el);
    const from = at && was.get(at.name)?.box;
    return from ? { x: from.left - at.to.left, y: from.top - at.to.top } : { x: 0, y: 0 };
  };

  for (const [name, el] of now) {
    const { to, k } = boxes.get(el)!;
    const from = was.get(name);
    const hand = dropped.get(name);
    if (hand) {
      dropped.delete(name);
      hand.done();
      moved = glide(el, k, hand.box.left - to.left, hand.box.top - to.top, 'settle') || moved;
      continue;
    }
    // Folded away before it moved on (a ticked to-do): in its new place it is new.
    if (!from || from.box.height <= 1) {
      // Unless it comes in with an animation of its own (a toast).
      if (onScreen(to) && !el.getAnimations?.().length) arrived.push(el);
      continue;
    }
    if (!(onScreen(from.box) || onScreen(to))) continue;
    // A row inside a section that moves too is carried by it: only its own part is left to do.
    const own = shift(el);
    const carried = shift(el.parentElement?.closest(NAMED));
    moved = glide(el, k, own.x - carried.x, own.y - carried.y, 'move') || moved;
  }

  // What is new waits for the others to make room for it, or it would show through them.
  const room = moved ? [{ opacity: 0, offset: 0.4 }] : [];
  for (const el of arrived) play(el, [{ opacity: 0 }, ...room, { opacity: 1 }], moved ? 'move' : 'enter');

  for (const place of gone) fadeOut(root, place);
}

/** A row that left fades where it was, as a picture: the real one is gone, with its focus and its clicks. */
function fadeOut(root: Element, { el, box, parent, width }: Place): void {
  if (left.has(el) || !onScreen(box) || !('animate' in el)) return;
  left.add(el);
  const picture = el.cloneNode(true) as HTMLElement;
  // Nothing that looks a row up may find this one: the focus would go to it.
  for (const one of [picture, ...picture.querySelectorAll<HTMLElement>('*')]) {
    one.removeAttribute('id');
    for (const key of Object.keys(one.dataset ?? {})) delete one.dataset[key];
  }
  picture.inert = true;
  picture.setAttribute('aria-hidden', 'true');
  // First in its list, so it is under the rows that come over it. Placed by measuring: whatever it hangs from, this holds.
  (parent.isConnected ? parent : root).prepend(picture);
  Object.assign(picture.style, { position: 'absolute', left: '0', top: '0', margin: '0', boxSizing: 'border-box', width: `${width}px`, pointerEvents: 'none', translate: 'none', animation: 'none' });
  const at = picture.getBoundingClientRect();
  const k = scaleOf(picture, at);
  picture.style.translate = `${(box.left - at.left) / k}px ${(box.top - at.top) / k}px`;
  const run = play(picture, [{ opacity: picture.style.opacity || 1 }, { opacity: 0 }], 'exit', { fill: 'forwards' });
  if (!run) { picture.remove(); return; }
  run.onfinish = run.oncancel = () => picture.remove();
}
