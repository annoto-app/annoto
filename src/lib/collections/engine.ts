import type { AnnotoObject, ObjectType } from '../../types/domain';
import { coerceValue, getValue } from '../types/propertyValues';
import type { BlockRow, EngineData, PropMeta, Row, Rule, SourceDef, FilterTree } from './types';
import { isGroup } from './treeOps';
import { propRegistry } from './registry';

/** add n days to a YYYY-MM-DD string, returning YYYY-MM-DD (UTC, pure). */
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}
const isEmptyVal = (v: unknown): boolean =>
  v == null || v === '' || (Array.isArray(v) && v.length === 0);

/** Resolve a prop's comparable value for a row. Built-ins read flat fields; real
 *  object props read from `properties` via the prop's kind. */
export function readValue(
  row: Row, prop: string, meta: PropMeta, entity: SourceDef['entity'], data: EngineData,
): unknown {
  if (entity === 'block') {
    return (row as unknown as Record<string, unknown>)[prop];
  }
  const o = row as AnnotoObject;
  switch (prop) {
    case 'type': return o.typeId;
    case 'title': return o.title;
    case 'created': return o.createdAt;
    case 'updated': return o.updatedAt;
    case 'tags': return data.tagsByObject.get(o.id) ?? [];
    case 'inbox': return o.inbox ? 'done' : 'open';
    default: {
      const kind = meta.kind === 'tags' || meta.kind === 'relation' ? 'text' : meta.kind;
      // object/number/date/label/text/checkbox all coerce through propertyValues
      return coerceValue(kind as never, getValue(o.properties, prop));
    }
  }
}

export function matchRule(
  rule: Rule, row: Row, reg: Record<string, PropMeta>, entity: SourceDef['entity'],
  data: EngineData, today: string,
): boolean {
  const meta = reg[rule.prop];
  if (!meta) return true; // lenient: unknown prop never excludes
  const v = readValue(row, rule.prop, meta, entity, data);
  if (rule.cmp === 'empty') return isEmptyVal(v);
  if (rule.cmp === 'nempty') return !isEmptyVal(v);

  const kind = meta.kind;
  // multi-value (tags, object relations)
  if (kind === 'tags' || kind === 'object') {
    const arr = (Array.isArray(v) ? v : []).map((x) => String(x).toLowerCase());
    const target = String(rule.value ?? '').toLowerCase();
    if (rule.cmp === 'has') return arr.includes(target);
    if (rule.cmp === 'nhas') return !arr.includes(target);
    return false;
  }
  // select / label / type / relation (single scalar)
  if (kind === 'label' || kind === 'relation' || meta.isType) {
    const s = v == null ? '' : String(v);
    if (rule.cmp === 'is') return s === rule.value;
    if (rule.cmp === 'is_not') return s !== rule.value;
    if (rule.cmp === 'any') return Array.isArray(rule.value) && rule.value.includes(s);
    if (rule.cmp === 'none') return Array.isArray(rule.value) && !rule.value.includes(s);
    return false;
  }
  if (kind === 'number') {
    if (typeof v !== 'number') return false;
    if (rule.cmp === 'eq') return v === Number(rule.value);
    if (rule.cmp === 'gt') return v > Number(rule.value);
    if (rule.cmp === 'lt') return v < Number(rule.value);
    if (rule.cmp === 'between' && Array.isArray(rule.value)) {
      return v >= Number(rule.value[0]) && v <= Number(rule.value[1]);
    }
    return false;
  }
  if (kind === 'date') {
    const iso = typeof v === 'string' && v !== '' ? v : null;
    if (iso == null) return false;
    if (rule.cmp === 'overdue') return iso < today;
    if (rule.cmp === 'today') return iso === today;
    if (rule.cmp === 'week') return iso >= today && iso <= addDays(today, 6);
    if (rule.cmp === 'next7') return iso >= today && iso <= addDays(today, 7);
    if (rule.cmp === 'dateEq') return iso === rule.value;
    if (rule.cmp === 'before') return typeof rule.value === 'string' && iso < rule.value;
    if (rule.cmp === 'after') return typeof rule.value === 'string' && iso > rule.value;
    return false;
  }
  if (kind === 'checkbox') {
    // Blocks always carry a real TaskState. Objects coerce through propertyValues,
    // where an UNSET checkbox is null (#35) — distinct from an explicit 'open'.
    // An unset checkbox is neither checked nor unchecked: it never matches.
    const state = entity === 'block'
      ? (row as BlockRow).state
      : (v === 'done' ? 'done' : v === 'doing' ? 'doing' : v === 'open' ? 'open' : null);
    if (state === null) return false;
    if (rule.cmp === 'checked') return state === 'done';
    if (rule.cmp === 'unchecked') return state !== 'done';
    if (rule.cmp === 'stateIs') return state === rule.value;
    return false;
  }
  // text / title
  const s = String(v ?? '').toLowerCase();
  const q = String(rule.value ?? '').toLowerCase();
  if (rule.cmp === 'contains') return s.includes(q);
  if (rule.cmp === 'is_text') return s === q;
  if (rule.cmp === 'starts') return s.startsWith(q);
  return false;
}

export function evalTree(
  node: FilterTree, row: Row, reg: Record<string, PropMeta>, entity: SourceDef['entity'],
  data: EngineData, today: string,
): boolean {
  if (!node.rules.length) return true;
  const test = (n: FilterTree['rules'][number]) =>
    isGroup(n) ? evalTree(n, row, reg, entity, data, today) : matchRule(n, row, reg, entity, data, today);
  return node.op === 'and' ? node.rules.every(test) : node.rules.some(test);
}

/** A collection just made: it holds no type yet, so nothing shows until one is picked. */
export const isUnset = (source: SourceDef): boolean =>
  source.entity === 'object' && source.typeIds !== 'any' && source.typeIds.length === 0;

export function sourceRows(source: SourceDef, data: EngineData): Row[] {
  if (source.entity === 'block') return data.blocks;
  if (source.typeIds === 'any') return data.objects;
  const set = new Set(source.typeIds);
  return data.objects.filter((o) => set.has(o.typeId));
}

/** Whether a rule of the tree reads `prop`. */
const reads = (node: FilterTree, prop: string): boolean =>
  node.rules.some((r) => (isGroup(r) ? reads(r, prop) : r.prop === prop));

export function runCollection(
  source: SourceDef, filter: FilterTree, types: ObjectType[], data: EngineData, today: string,
): Row[] {
  const reg = propRegistry(source, types);
  // A capture stays in the Inbox until it is filed, as in the sidebar's lists; a rule on Inbox asks for it.
  const captures = reads(filter, 'inbox');
  const filed = (r: Row) => captures || !('inbox' in r) || !r.inbox;
  return sourceRows(source, data).filter((r) => filed(r) && evalTree(filter, r, reg, source.entity, data, today));
}

export function sortRows(
  rows: Row[], levels: { prop: string; dir: 'asc' | 'desc' }[], reg: Record<string, PropMeta>,
): Row[] {
  if (!levels.length) return rows;
  const entity = ('entity' in (rows[0] ?? {})) ? 'block' : 'object';
  const data: EngineData = { objects: [], blocks: [], tagsByObject: new Map() };
  const cmp = (a: Row, b: Row): number => {
    for (const l of levels) {
      const meta = reg[l.prop] ?? { id: l.prop, label: l.prop, kind: 'text' as const };
      let x = readValue(a, l.prop, meta, entity as SourceDef['entity'], data);
      let y = readValue(b, l.prop, meta, entity as SourceDef['entity'], data);
      // Without a value, last: whichever way it is sorted, the filled rows are the ones to read.
      const [noX, noY] = [x == null || x === '', y == null || y === ''];
      if (noX || noY) { if (noX && noY) continue; return noX ? 1 : -1; }
      if (typeof x === 'string' || typeof y === 'string') { x = String(x ?? '').toLowerCase(); y = String(y ?? '').toLowerCase(); }
      const r = x! < y! ? -1 : x! > y! ? 1 : 0;
      if (r) return l.dir === 'desc' ? -r : r;
    }
    return 0;
  };
  return [...rows].sort(cmp);
}
