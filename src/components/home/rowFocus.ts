/**
 * Runs an action on the row that has focus (on its title, its box or one of its buttons). When the row goes, focus
 * moves to the one that took its place, instead of off the page.
 */
export async function keepRowFocus(run: () => Promise<void>): Promise<void> {
  const focused = document.activeElement;
  const home = focused?.closest('.home');
  const rows = () => [...(home?.querySelectorAll<HTMLElement>('[data-home-row]') ?? [])];
  const at = rows().findIndex((r) => r === focused || r.closest('li')?.contains(focused));
  await run();
  if (at < 0) return;
  requestAnimationFrame(() => {
    if (focused?.isConnected || !home?.isConnected) return;
    const left = rows();
    left[Math.min(at, left.length - 1)]?.focus();
  });
}
