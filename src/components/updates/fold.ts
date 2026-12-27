import { play, still } from '../../lib/motion/motion';

/** A whole window's worth of colour: slower than a surface, as it has further to go. */
const FOLD_MS = 640;

interface Dot { x: number; y: number; size: number }

/** The mark's dot, the centre of everything here, on the screen (ui/AppLogo: 48, 24 in a 96 box). */
function dotOf(mark: Element): Dot {
  const box = mark.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 4, size: box.width };
}

interface End { dot: Dot; clip: string }

/** Draws the page between two ends, its mark and rings with it; `done` when it is over, at once where nothing moves. */
function draw(page: HTMLElement, from: End, to: End, done: () => void): () => void {
  const mark = page.querySelector('.upd-mark')!;
  const own = dotOf(mark);
  const options = { duration: FOLD_MS, fill: 'both' } as const;
  const markAt = ({ x, y, size }: Dot): Keyframe => ({ transformOrigin: '50% 25%', transform: `translate(${x - own.x}px, ${y - own.y}px) scale(${size / own.size})` });
  const runs = [
    play(page, [{ clipPath: from.clip }, { clipPath: to.clip }], 'move', options),
    play(mark, [markAt(from.dot), markAt(to.dot)], 'move', options),
    ...[...page.querySelectorAll('.upd-rings > i')].map((ring) => {
      const radius = parseFloat(getComputedStyle(ring).getPropertyValue('--_r'));
      const ringAt = ({ x, y, size }: Dot): Keyframe => ({ clipPath: `circle(${(radius * size) / own.size}px at ${x}px ${y}px)` });
      return play(ring, [ringAt(from.dot), ringAt(to.dot)], 'move', options);
    }),
  ];
  return whenOver(runs, done);
}

function whenOver(runs: (Animation | null)[], done: () => void): () => void {
  const [last] = runs;
  if (last) last.onfinish = done;
  else done();
  return () => runs.forEach((run) => run?.cancel());
}

const fade = (page: HTMLElement, frames: Keyframe[], done: () => void) => whenOver([play(page, frames, 'enter', { fill: 'both' })], done);

/** The page grows out of a logo's dot until it fills the window. */
export function unfoldFrom(page: HTMLElement, logo: Element | null, done: () => void): () => void {
  if (still() || !logo) return fade(page, [{ opacity: 0 }, { opacity: 1 }], done);
  const [from, to] = [dotOf(logo), dotOf(page.querySelector('.upd-mark')!)];
  const far = Math.hypot(Math.max(to.x, window.innerWidth - to.x), Math.max(to.y, window.innerHeight - to.y));
  const stop = draw(page, { dot: from, clip: `circle(2px at ${from.x}px ${from.y}px)` }, { dot: to, clip: `circle(${far}px at ${to.x}px ${to.y}px)` }, done);
  const words = play(page.querySelector('.upd__words')!, [{ opacity: 0 }, { opacity: 1 }], 'enter', { delay: FOLD_MS * 0.7, fill: 'both' }); // once the mark they stand under is nearly still
  return () => { stop(); words?.cancel(); };
}

/** The page folds into a dialog's header that is drawn with the same rings and mark; `done` takes the page away. */
export function foldInto(page: HTMLElement, header: HTMLElement, done: () => void): () => void {
  if (still()) return fade(page, [{ opacity: 1 }, { opacity: 0 }], done);
  const box = header.getBoundingClientRect();
  const corner = getComputedStyle(header.parentElement!).borderTopLeftRadius;
  const cut = `inset(${box.top}px ${window.innerWidth - box.right}px ${window.innerHeight - box.bottom}px ${box.left}px round ${corner} ${corner} 0px 0px)`;
  const words = play(page.querySelector('.upd__words')!, [{ opacity: 1 }, { opacity: 0 }], 'exit', { fill: 'forwards' });
  const stop = draw(
    page,
    { dot: dotOf(page.querySelector('.upd-mark')!), clip: 'inset(0px round 0px)' },
    { dot: dotOf(header.querySelector('.an-dialog__icon > svg')!), clip: cut },
    done,
  );
  return () => { stop(); words?.cancel(); };
}
