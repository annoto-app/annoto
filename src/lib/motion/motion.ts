/**
 * Motion from code, for what CSS alone cannot do: going from where an element was to where it is. Durations and
 * curves are the tokens' (styles/annoto/tokens/motion.css), read when they are needed, so there is one place to
 * change them. Everything else is a CSS transition with the same tokens.
 */

/** enter: arriving. exit: leaving. move: changing place. settle: let go by a hand, or grown out of its place. */
export type Motion = 'enter' | 'exit' | 'move' | 'settle';

/** What slideFrom needs to know of where a thing was. */
export type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/** Reduce Motion is on: nothing changes place or size. Fades stay. */
export const still = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** A `--motion-*` token as element.animate() wants it; null when there is none, or its curve is unknown here. */
function timingOf(motion: Motion): { duration: number; easing: string } | null {
  const token = getComputedStyle(document.documentElement).getPropertyValue(`--motion-${motion}`).trim();
  const [, amount, unit, easing] = /^([\d.]+)(ms|s)\s+(.+)$/.exec(token) ?? [];
  if (!easing) return null;
  if (globalThis.CSS?.supports?.('transition-timing-function', easing) === false) return null;
  return { duration: Number(amount) * (unit === 's' ? 1000 : 1), easing };
}

/** Animates with a token's timing. Null when it cannot, and the element simply is where it ends. */
export function play(el: Element, frames: Keyframe[], motion: Motion, options: KeyframeAnimationOptions = {}): Animation | null {
  const timing = 'animate' in el ? timingOf(motion) : null;
  return timing && el.animate(frames, { ...timing, ...options });
}

/**
 * Moves an element (or its `pseudoElement`) from `from` to where it is now. Only its picture moves: the layout is
 * already the new one, so nothing waits for it.
 */
export function slideFrom(el: Element, from: Box, motion: Motion, pseudoElement?: string): Animation | null {
  if (still()) return null;
  const to = el.getBoundingClientRect();
  const [dx, dy] = [from.left - to.left, from.top - to.top];
  const [sx, sy] = [to.width ? from.width / to.width : 1, to.height ? from.height / to.height : 1];
  if (Math.hypot(dx, dy) < 1 && Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1) return null;
  const transformOrigin = '0 0';
  return play(el, [{ transformOrigin, transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin, transform: 'none' }], motion, { pseudoElement });
}

/**
 * The whole page changes at once (the theme, an onboarding step): one crossfade, in place of parts that fade beside
 * parts that snap. `done` runs when it is over, at once where there are no view transitions.
 */
export function crossfade(change: () => void, done?: () => void): void {
  if (!document.startViewTransition) {
    change();
    done?.();
    return;
  }
  // `finished` also settles when a newer transition cuts this one short; `ready` then rejects, which is no error.
  const run = document.startViewTransition(change);
  run.ready.catch(() => {});
  void run.finished.finally(() => done?.()).catch(() => {});
}
