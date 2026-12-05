import type { AnnotoObject, ObjectType } from '../../types/domain';
import { dateLabel } from '../../lib/date/day';
import { getValue } from '../../lib/types/propertyValues';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

interface Context {
  pageTypeId: string;
  dailyNoteTypeId: string | null;
  /** Today, YYYY-MM-DD. */
  today: string;
}

/**
 * The quiet detail at the end of an object's row: what tells two rows apart, and nothing a row already shows.
 * A meeting: its date (two "Weekly review" rows read as two meetings). A daily note: its year when not this one (its
 * title is the day). A page: nothing (most objects are pages: "Page" on every row says nothing). Any other type: its
 * name. ponytail: only the Meeting type shows a date; a type-level "date to show" setting if another type needs it.
 */
export function refMeta(obj: AnnotoObject, type: ObjectType | undefined, { pageTypeId, dailyNoteTypeId, today }: Context): string {
  if (obj.typeId === dailyNoteTypeId) {
    return ISO_DAY.test(obj.title) && obj.title.slice(0, 4) !== today.slice(0, 4) ? obj.title.slice(0, 4) : '';
  }
  if (!type || type.id === pageTypeId) return '';
  if (type.name.trim().toLowerCase() === 'meeting') {
    const def = type.properties.find((p) => p.kind === 'date');
    const on = def ? getValue(obj.properties, def.id) : undefined;
    if (typeof on === 'string' && ISO_DAY.test(on)) return dateLabel(on, today);
  }
  return type.name;
}
