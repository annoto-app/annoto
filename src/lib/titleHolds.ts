import { objectLabel } from './objectLabel';

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Whether the title, as it is shown, holds every typed word somewhere, any case or accent. */
export function titleHolds(title: string, query: string): boolean {
  const label = fold(objectLabel(title));
  return fold(query).split(/\s+/).every((word) => label.includes(word));
}
