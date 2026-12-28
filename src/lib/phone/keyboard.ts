/** Less than this is the browser's own bar coming and going, not a keyboard. */
const KEYBOARD_PX = 120;

/**
 * A phone's keyboard lies over the page and moves nothing: what is held at the bottom of the screen stays under it.
 * Keeps its height in `--kb`, and `data-keyboard` on the root while it is open, until the returned function is called.
 * `screen` is an element fixed to the four edges: how much of it the keyboard covers is what counts.
 */
export function followKeyboard(screen: Element): () => void {
  const seen = window.visualViewport;
  if (!seen) return () => {};
  const root = document.documentElement;
  const measure = () => {
    const covered = seen.scale > 1.01 ? 0 : Math.round(screen.getBoundingClientRect().bottom - seen.offsetTop - seen.height);
    const open = covered > KEYBOARD_PX;
    root.style.setProperty('--kb', open ? `${covered}px` : '0px');
    // The browser pushes the whole page up to show a field, and leaves it there.
    if (!open && root.hasAttribute('data-keyboard')) window.scrollTo(0, 0);
    root.toggleAttribute('data-keyboard', open);
  };
  measure();
  seen.addEventListener('resize', measure);
  seen.addEventListener('scroll', measure);
  return () => {
    seen.removeEventListener('resize', measure);
    seen.removeEventListener('scroll', measure);
    root.style.removeProperty('--kb');
    root.removeAttribute('data-keyboard');
  };
}
