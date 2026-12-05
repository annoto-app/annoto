import type { AnnotoObject } from '../../../types/domain';
import type { Row, BlockRow } from '../../../lib/collections/types';
import type { DisplayRow, RowLookups } from './surfaceTypes';
import { objectLabel } from '../../../lib/objectLabel';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const isBlockRow = (r: Row): r is BlockRow => (r as BlockRow).entity === 'block';

export function toDisplayRow(row: Row, lookups: RowLookups): DisplayRow {
  if (isBlockRow(row)) {
    return {
      id: row.id, isBlock: true, title: row.title,
      done: row.state === 'done', state: row.state, due: row.due, repeat: row.repeat ?? null, time: row.time ?? null,
      // Daily-note sources stay neutral: their red type tint beside the red
      // overdue badge read as a second due date. ponytail: ISO-title check, as objectLabel.
      color: ISO_DAY.test(row.parent) ? undefined : lookups.typeColor(row.parentTypeId),
      icon: lookups.typeIcon(row.parentTypeId),
      // A task that IS an object (a Project with a status) has itself as source: name its type instead.
      typeLabel: row.id === 'obj:' + row.objectId ? lookups.typeName(row.parentTypeId) : objectLabel(row.parent),
      navable: true,
    };
  }
  const o = row as AnnotoObject;
  const due = typeof o.properties?.due === 'string' ? (o.properties.due as string) : null;
  const state = lookups.taskState(o);
  return {
    id: o.id, isBlock: false, title: objectLabel(o.title), done: state === 'done', state, due,
    color: lookups.typeColor(o.typeId), icon: lookups.typeIcon(o.typeId),
    typeLabel: lookups.typeName(o.typeId), navable: true,
  };
}
