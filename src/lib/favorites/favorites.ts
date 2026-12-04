// Favorites: starred objects, kept in the order the person drags them into.
// The order is a fractional position on the object row (objects.favorite_position, NULL = not starred),
// so a move writes one row and syncs like any other edit.
import type { AnnotoObject } from '../../types/domain';
import { positionBetween } from '../db/position';

export interface FavoriteWrite {
  id: string;
  position: number;
}

const isStarred = (o: AnnotoObject): boolean => o.favoritePosition !== null && o.favoritePosition !== undefined;

/** The starred objects, first to last. */
export function favoritesOf(objects: readonly AnnotoObject[]): AnnotoObject[] {
  return objects.filter(isStarred).sort((a, b) => a.favoritePosition! - b.favoritePosition!);
}

/** Where a newly starred object goes: after the last favorite. */
export function appendPosition(favorites: readonly AnnotoObject[]): number {
  return positionBetween(favorites.at(-1)?.favoritePosition ?? null, null)!;
}

/** The writes that move favorite `id` to `toIndex` in `favorites` (as returned by favoritesOf).
 *  Normally one; every favorite is renumbered when its new neighbours are too close to split. */
export function planMove(favorites: readonly AnnotoObject[], id: string, toIndex: number): FavoriteWrite[] {
  const from = favorites.findIndex((o) => o.id === id);
  if (from < 0) return [];
  const rest = favorites.filter((o) => o.id !== id);
  const at = Math.min(Math.max(toIndex, 0), rest.length);
  if (at === from) return [];
  const position = positionBetween(rest[at - 1]?.favoritePosition ?? null, rest[at]?.favoritePosition ?? null);
  if (position !== null) return [{ id, position }];
  const ordered = [...rest.slice(0, at), favorites[from], ...rest.slice(at)];
  return ordered.map((o, i) => ({ id: o.id, position: i + 1 }));
}

/** planMove's index for a drop of the favorite at `from` before (or `after`) the one at `over`. */
export function dropIndex(from: number, over: number, after: boolean): number {
  const at = after ? over + 1 : over;
  return at > from ? at - 1 : at;
}
