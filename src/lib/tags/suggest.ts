// Tag autocomplete (#12): the rows the `#` menu in the editor and the tag field offer for what has been typed.
import type { Tag } from '../../types/domain';

/** Tag rows a menu shows at most, besides "Create tag". */
const MAX_TAG_ROWS = 8;

export type TagRow = { kind: 'tag'; tag: Tag; uses: number } | { kind: 'create'; name: string };

const fold = (name: string): string => name.trim().normalize('NFC').toLocaleLowerCase();

/** Two names for the same tag: case and surrounding spaces do not count. */
export function sameTagName(a: string, b: string): boolean {
  return fold(a) === fold(b);
}

/** A typed tag name without its `#`. */
export function tagQuery(typed: string): string {
  return typed.trim().replace(/^#+/, '').trim();
}

/**
 * Existing tags matching `typed` (names starting with it first, then the most used, then the newest), without the
 * ones in `exclude` (the object's own), capped; then "Create tag" when no tag has that name yet.
 * `membership`: object id → its tag names, as the store keeps it.
 */
export function tagRows(
  tags: readonly Tag[],
  membership: ReadonlyMap<string, readonly string[]>,
  typed: string,
  exclude: ReadonlySet<string> = new Set(),
): TagRow[] {
  const query = tagQuery(typed);
  const q = fold(query);
  const uses = new Map<string, number>();
  for (const names of membership.values()) for (const n of names) uses.set(fold(n), (uses.get(fold(n)) ?? 0) + 1);
  const rank = (t: Tag) => (fold(t.name).startsWith(q) ? 0 : 1);
  const rows: TagRow[] = tags
    .filter((t) => !exclude.has(t.id) && fold(t.name).includes(q))
    .map((t) => ({ kind: 'tag' as const, tag: t, uses: uses.get(fold(t.name)) ?? 0 }))
    .sort((a, b) => rank(a.tag) - rank(b.tag) || b.uses - a.uses || b.tag.createdAt.localeCompare(a.tag.createdAt) || a.tag.name.localeCompare(b.tag.name))
    .slice(0, MAX_TAG_ROWS);
  const taken = tags.some((t) => fold(t.name) === q);
  return query && !taken ? [...rows, { kind: 'create', name: query }] : rows;
}

/** Id of a row in a tag list (the tag field points aria-activedescendant at it). */
export const tagOptionId = (listId: string, index: number): string => `${listId}-${index}`;
