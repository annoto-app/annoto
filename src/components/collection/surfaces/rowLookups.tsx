import type { ReactNode } from 'react';
import { getValue } from '../../../lib/types/propertyValues';
import { asTypeColor } from '../../../lib/typeColor';
import { resolveTypeIcon } from '../../../lib/icons/typeIcon';
import { objectTaskState } from '../../../lib/tasks/statusLabel';
import type { AnnotoObject, ObjectType, PropertyDef } from '../../../types/domain';
import { dateLabel, todayIso } from '../../../lib/date/day';
import { objectLabel } from '../../../lib/objectLabel';
import { Badge } from '../../ui/Badge';
import type { BlockRow, Row } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';

export const isBlockRow = (r: Row): r is BlockRow => (r as BlockRow).entity === 'block';

const BUILTIN_LABELS: Record<string, string> = {
  title: 'Title', type: 'Type', due: 'Due', created: 'Created', updated: 'Updated', tags: 'Tags',
  parent: 'Source', state: 'State', checked: 'Done',
};

const DATE_COLS = new Set(['due', 'created', 'updated']);

function propDef(types: ObjectType[], prop: string): PropertyDef | undefined {
  for (const t of types) {
    const d = t.properties.find((p) => p.id === prop);
    if (d) return d;
  }
  return undefined;
}

/** A property value as plain readable text: dates spelled out, related objects by title
 *  (never raw ISO stamps or ids). Board columns group on this. */
export function formatText(row: Row, prop: string, types: ObjectType[], objects: AnnotoObject[] = [], today = todayIso()): string {
  if (isBlockRow(row)) {
    const v = (row as unknown as Record<string, unknown>)[prop];
    if (prop === 'parent' && typeof v === 'string') return objectLabel(v); // a daily note reads as its day
    return Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
  }
  const o = row as AnnotoObject;
  if (prop === 'title') return o.title;
  if (prop === 'type') return types.find((t) => t.id === o.typeId)?.name ?? 'Untyped';
  if (prop === 'created' || prop === 'updated') {
    const at = prop === 'created' ? o.createdAt : o.updatedAt;
    return at ? dateLabel(at.slice(0, 10), today) : '';
  }
  const v = getValue(o.properties, prop);
  if (v == null || v === '') return '';
  const kind = propDef(types, prop)?.kind;
  if (kind === 'date' && typeof v === 'string') return dateLabel(v, today);
  if (kind === 'object' && Array.isArray(v)) {
    return v.map((id) => objects.find((x) => x.id === id)).filter(Boolean).map((x) => objectLabel(x!.title)).join(', ');
  }
  return Array.isArray(v) ? v.join(', ') : String(v);
}

/** formatText for a table cell, with label values worn as chips. */
export function formatCell(row: Row, prop: string, types: ObjectType[], objects: AnnotoObject[] = [], today = todayIso()): ReactNode {
  const text = formatText(row, prop, types, objects, today);
  return text && !isBlockRow(row) && propDef(types, prop)?.kind === 'label' ? <Badge pill>{text}</Badge> : text;
}

/** Build the per-type lookups every surface needs from the object-type catalogue. */
export function buildRowLookups(types: ObjectType[], objects: AnnotoObject[] = [], today = todayIso()): RowLookups {
  return {
    typeName: (id) => types.find((t) => t.id === id)?.name ?? 'Untyped',
    typeColor: (id) => asTypeColor(types.find((t) => t.id === id)?.color ?? null),
    typeIcon: (id) => resolveTypeIcon(types.find((t) => t.id === id)?.icon ?? null),
    taskState: (o) => {
      const t = types.find((t) => t.id === o.typeId);
      return t ? objectTaskState(o.properties, t.properties) : null;
    },
    cell: (row, prop) => formatCell(row, prop, types, objects, today),
    text: (row, prop) => formatText(row, prop, types, objects, today),
    isDate: (prop) => DATE_COLS.has(prop) || propDef(types, prop)?.kind === 'date',
    choices: (prop) => propDef(types, prop)?.choices ?? [],
    rowProps: (row) => (isBlockRow(row) ? [] : types.find((t) => t.id === (row as AnnotoObject).typeId)?.properties.map((p) => p.id) ?? []),
    def: (row, prop) => (isBlockRow(row) ? undefined : types.find((t) => t.id === (row as AnnotoObject).typeId)?.properties.find((p) => p.id === prop)),
    colLabel: (prop) => BUILTIN_LABELS[prop] ?? propDef(types, prop)?.name ?? prop,
  };
}
