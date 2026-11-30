import { readValue } from './engine';
import type { EngineData, PropMeta, Row, SourceDef } from './types';

const EMPTY = '—';

export type GroupSection = { key: string; rows: Row[] };
export type GroupNodeResult = {
  prop: string;
  key: string;
  count: number;
  rows: Row[] | null;
  children: GroupNodeResult[] | null;
};

export function groupOne(
  rows: Row[], prop: string, reg: Record<string, PropMeta>, entity: SourceDef['entity'], data: EngineData,
): GroupSection[] {
  const meta = reg[prop] ?? { id: prop, label: prop, kind: 'text' as const };
  const isMulti = meta.kind === 'tags' || meta.kind === 'object';

  if (isMulti) {
    const keys: string[] = [];
    for (const r of rows) {
      const v = readValue(r, prop, meta, entity, data);
      const vals = Array.isArray(v) && v.length ? v.map(String) : [EMPTY];
      for (const k of vals) if (!keys.includes(k)) keys.push(k);
    }
    return keys
      .map((k) => ({
        key: k,
        rows: rows.filter((r) => {
          const v = readValue(r, prop, meta, entity, data);
          const vals = Array.isArray(v) ? v.map(String) : [];
          return k === EMPTY ? vals.length === 0 : vals.includes(k);
        }),
      }))
      .filter((s) => s.rows.length);
  }

  const keys: string[] = [];
  for (const r of rows) {
    const v = readValue(r, prop, meta, entity, data);
    const k = v == null || v === '' ? EMPTY : String(v);
    if (!keys.includes(k)) keys.push(k);
  }
  return keys
    .map((k) => ({
      key: k,
      rows: rows.filter((r) => {
        const v = readValue(r, prop, meta, entity, data);
        const rk = v == null || v === '' ? EMPTY : String(v);
        return rk === k;
      }),
    }))
    .filter((s) => s.rows.length);
}

export function groupTree(
  rows: Row[], props: string[], reg: Record<string, PropMeta>, entity: SourceDef['entity'],
  data: EngineData, level = 0,
): GroupNodeResult[] {
  const prop = props[level];
  const last = level === props.length - 1;
  return groupOne(rows, prop, reg, entity, data).map((s) => ({
    prop,
    key: s.key,
    count: s.rows.length,
    rows: last ? s.rows : null,
    children: last ? null : groupTree(s.rows, props, reg, entity, data, level + 1),
  }));
}
