import { homeFolds, type HomeSectionId } from '../../lib/home/prefs';

/** Unfolds the section if it is folded, then moves to its first row (its heading when it has none), or to `to`. */
export function goToSection(id: HomeSectionId, to = '[data-home-row]'): void {
  const go = () => {
    const heading = document.getElementById(`home-${id}`);
    (heading?.closest('section')?.querySelector<HTMLElement>(to) ?? heading)?.focus();
  };
  if (!homeFolds[id].get()) return go();
  homeFolds[id].set(false);
  requestAnimationFrame(go);
}
