import type { Row } from '../../../lib/collections/types';
import type { PropertyDef } from '../../../types/domain';
import { isBlockRow } from './rowLookups';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The editor a table cell takes, null where it is only read. `def` is the column's property on the row's own type.
 *  A to-do's words live in its note and have no writer here, and a daily note's title is its day. */
export function cellKind(row: Row, col: string, def: PropertyDef | undefined): PropertyDef['kind'] | null {
  if (isBlockRow(row)) return col === 'due' ? 'date' : null;
  if (col === 'title') return ISO_DAY.test((row as { title: string }).title) ? null : 'text';
  return def?.kind ?? null;
}
