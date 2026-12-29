import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { SearchHit } from '../db/SearchRepo';
import { refMeta } from '../../components/object-chip/refMeta';
import { titleMatches } from '../search/matchText';
import type { LauncherHit } from './bridge';

const RECENT_COUNT = 3;

/** What the rows are drawn from (the workspace store has it all). */
export interface Shelf {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  pageTypeId: string;
  dailyNoteTypeId: string | null;
}

/** An object's row, as ⌘K draws it: its type's icon and color, and what tells it from another of the same name. */
function rowOf(obj: AnnotoObject | undefined, title: string, objectId: string, shelf: Shelf, today: string): LauncherHit {
  const type = obj && shelf.objectTypes.find((t) => t.id === obj.typeId);
  return { objectId, title, icon: type?.icon ?? null, color: type?.color ?? null, meta: obj ? refMeta(obj, type, { ...shelf, today }) : '' };
}

/** The search's hits as rows; the note's words only where the title does not say why it was found. */
export function hitRows(hits: SearchHit[], q: string, shelf: Shelf, today: string): LauncherHit[] {
  return hits.map(({ objectId, title, snippet }) => {
    const row = rowOf(shelf.objects.find((o) => o.id === objectId), title, objectId, shelf, today);
    return snippet && !titleMatches(title, q) ? { ...row, snippet } : row;
  });
}

/** The objects changed last. Daily notes aside: today's has its own row. */
export function recentRows(shelf: Shelf, today: string): LauncherHit[] {
  return shelf.objects
    .filter((o) => o.typeId !== shelf.dailyNoteTypeId && shelf.objectTypes.some((t) => t.id === o.typeId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, RECENT_COUNT)
    .map((o) => rowOf(o, o.title, o.id, shelf, today));
}
