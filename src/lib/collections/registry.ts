import type { ObjectType, PropertyDef } from '../../types/domain';
import { unionDefs } from '../query/unionDefs';
import { opNeedsValue } from './ops';
import type { Op, PropMeta, Rule, SourceDef } from './types';

function metaForDef(d: PropertyDef): PropMeta {
  return { id: d.id, label: d.name, kind: d.kind, options: d.choices };
}

const BLOCK_PROPS: PropMeta[] = [
  { id: 'title', label: 'Title', kind: 'text' },
  { id: 'state', label: 'State', kind: 'checkbox' },
  { id: 'checked', label: 'Done', kind: 'checkbox' },
  { id: 'due', label: 'Due date', kind: 'date' },
  { id: 'parent', label: 'Source', kind: 'relation' },
  { id: 'tags', label: 'Tags', kind: 'tags' },
  { id: 'created', label: 'Created', kind: 'date' },
];

export function propRegistry(source: SourceDef, types: ObjectType[]): Record<string, PropMeta> {
  const reg: Record<string, PropMeta> = {};
  if (source.entity === 'block') {
    for (const m of BLOCK_PROPS) reg[m.id] = m;
    return reg;
  }
  const typeIds = source.typeIds === 'any' ? types.map((t) => t.id) : source.typeIds;
  const typeNames = Object.fromEntries(types.map((t) => [t.id, t.name]));
  const builtins: PropMeta[] = [
    { id: 'type', label: 'Type', kind: 'label', isType: true, options: typeIds, optionLabels: typeNames },
    { id: 'title', label: 'Title', kind: 'text' },
    { id: 'tags', label: 'Tags', kind: 'tags' },
    { id: 'created', label: 'Created', kind: 'date' },
    { id: 'updated', label: 'Updated', kind: 'date' },
    { id: 'inbox', label: 'Inbox', kind: 'checkbox' },
  ];
  for (const m of builtins) reg[m.id] = m;
  for (const d of unionDefs(typeIds, types)) reg[d.id] = metaForDef(d);
  return reg;
}

export function defaultValue(meta: PropMeta, cmp: Op): unknown {
  if (!opNeedsValue(cmp)) return undefined;
  if (cmp === 'any' || cmp === 'none') return [meta.options?.[0] ?? ''];
  if (cmp === 'between') return [0, 100];
  if (meta.kind === 'label' || meta.kind === 'relation') return meta.options?.[0] ?? '';
  if (meta.kind === 'number') return 50;
  if (meta.kind === 'date') return '';
  if (meta.kind === 'tags' || meta.kind === 'object') return '';
  if (meta.kind === 'checkbox') return 'done';
  return '';
}

export function defaultRule(source: SourceDef, types: ObjectType[]): Rule {
  const reg = propRegistry(source, types);
  if (source.entity === 'block') {
    return { id: '', prop: 'state', cmp: 'unchecked' };
  }
  const meta = reg.type;
  return { id: '', prop: 'type', cmp: 'is', value: defaultValue(meta, 'is') };
}
