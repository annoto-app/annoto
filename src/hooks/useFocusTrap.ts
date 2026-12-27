import { useEffect, useRef, type RefObject } from 'react';

// Tab stops only: a control taken out of the Tab order (tabindex="-1", as palette rows the arrows move through) is
// neither focused on open nor counted as the first or last stop, or Tab would leave the trap past it.
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
].map((s) => `${s}:not([tabindex="-1"])`).join(',');

interface FocusTrapOptions {
  /** Called when Escape is pressed while focus is inside the container. */
  onEscape?: () => void;
  /** Disable the trap (e.g. while a modal is closed). @default true */
  active?: boolean;
  /** Asked on teardown: false when the dialog took the person somewhere else, so focus
   *  should not jump back to (and ring) the control that opened it. @default always */
  restoreFocus?: () => boolean;
}

/**
 * Trap keyboard focus inside a container while a modal/overlay is open:
 * - focuses the first focusable element (or the container itself) on activation,
 * - cycles Tab / Shift+Tab within the container,
 * - keeps focus inside when the control that had it goes (a next step takes its place),
 * - routes Escape to `onEscape`,
 * - restores focus to the previously-focused element on teardown.
 *
 * The container must be referenced by `ref`. If it has no tabindex, one is added
 * so it can receive focus when it holds no focusable children.
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  { onEscape, active = true, restoreFocus }: FocusTrapOptions = {},
): void {
  // Keep the callbacks in refs so an inline arrow from the consumer does not
  // re-run the effect (which would re-steal focus) on every render.
  const onEscapeRef = useRef(onEscape);
  const restoreRef = useRef(restoreFocus);
  useEffect(() => {
    onEscapeRef.current = onEscape;
    restoreRef.current = restoreFocus;
  });

  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (!node) return;

    // Don't capture focus we'd want to restore if it's already inside this
    // container (e.g. a nested trap) — restoring it would be meaningless.
    const previouslyFocused = node.contains(document.activeElement)
      ? null
      : (document.activeElement as HTMLElement | null);
    const addedTabindex = !node.hasAttribute('tabindex');
    if (addedTabindex) node.setAttribute('tabindex', '-1');

    const focusables = (): HTMLElement[] =>
      Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    // A control marked data-no-autofocus (a dialog's Close) is skipped: opening on it would ring it and show its tooltip.
    const initial = focusables().find((el) => !el.hasAttribute('data-no-autofocus')) ?? node;
    initial.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (onEscapeRef.current) {
          e.preventDefault();
          onEscapeRef.current();
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const els = focusables();
      if (els.length === 0) {
        e.preventDefault();
        node.focus();
        return;
      }
      const first = els[0];
      const last = els[els.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === node)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };

    // The browser drops focus on the page when the focused control is removed or disabled: Esc and Tab would stop working.
    const keepInside = new MutationObserver(() => {
      if (document.activeElement === document.body) node.focus();
    });
    keepInside.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });

    node.addEventListener('keydown', onKeyDown);
    return () => {
      keepInside.disconnect();
      node.removeEventListener('keydown', onKeyDown);
      if (addedTabindex) node.removeAttribute('tabindex');
      // Restore focus to where it was before the trap opened, as long as that
      // element is still in the document. We never captured focus that was
      // already inside this container (see above), so this won't fight a parent trap.
      if (previouslyFocused?.isConnected && (restoreRef.current?.() ?? true)) previouslyFocused.focus();
    };
  }, [ref, active]);
}
