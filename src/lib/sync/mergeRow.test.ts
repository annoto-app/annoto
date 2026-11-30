// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { canonicalJson, rowHash } from './canonical';
import { mergeRow } from './mergeRow';
import { syncedTable } from './tables';

const objects = syncedTable('objects');
const base = { id: 'o1', title: 'A', properties: '{"s":"todo"}', updated_at: '2026-11-01T10:00:00.000Z' };

describe('mergeRow', () => {
  it('takes the side that changed', () => {
    const r = mergeRow(objects, base, { ...base, title: 'B' }, { ...base });
    expect(r.row.title).toBe('B');
    expect(r.conflicts).toEqual([]);
  });

  it('merges properties per key', () => {
    const r = mergeRow(
      objects,
      base,
      { ...base, properties: '{"s":"todo","due":"2026-11-10"}' },
      { ...base, properties: '{"s":"done"}' },
    );
    expect(JSON.parse(r.row.properties as string)).toEqual({ s: 'done', due: '2026-11-10' });
  });

  it('newer updated_at wins a both-sides change', () => {
    const r = mergeRow(
      objects,
      base,
      { ...base, title: 'Mac', updated_at: '2026-11-01T12:00:00.000Z' },
      { ...base, title: 'Phone', updated_at: '2026-11-01T11:00:00.000Z' },
    );
    expect(r.row.title).toBe('Mac');
    expect(r.row.updated_at).toBe('2026-11-01T12:00:00.000Z');
    expect(r.conflicts).toEqual([{ column: 'title', lost: 'Phone' }]);
  });

  it('remote wins without updated_at', () => {
    const tags = syncedTable('tags');
    const b = { id: 't1', color: 'red' };
    const r = mergeRow(tags, b, { ...b, color: 'blue' }, { ...b, color: 'green' });
    expect(r.row.color).toBe('green');
    expect(r.conflicts).toEqual([{ column: 'color', lost: 'blue' }]);
  });

  it('no base: equal columns merge silently', () => {
    const r = mergeRow(objects, null, { ...base }, { ...base });
    expect(r.row).toEqual(base);
    expect(r.conflicts).toEqual([]);
  });

  it('produces identical properties whichever side is local', () => {
    const a = { ...base, properties: '{"s":"todo","due":"2026-11-10"}' };
    const b = { ...base, properties: '{"s":"done","zeta":1}' };
    const ab = mergeRow(objects, base, a, b);
    const ba = mergeRow(objects, base, b, a);
    expect(ab.conflicts).toEqual([]);
    expect(ab.row.properties).toBe(ba.row.properties);
  });

  it('does not conflict when JSON columns differ only in key order', () => {
    const b0 = { ...base, properties: '{"a":1,"b":2}' };
    const r = mergeRow(
      objects,
      b0,
      { ...b0, title: 'L', properties: '{"b":3,"a":1}' },
      { ...b0, title: 'R', properties: '{ "a": 1, "b": 3 }', updated_at: '2026-11-01T11:00:00.000Z' },
    );
    expect(r.conflicts.some((c) => c.column === 'properties')).toBe(false);
  });

  it('a column missing on one side is unchanged by that side', () => {
    const tags = syncedTable('tags');
    const b = { id: 't1', name: 'a' };
    const r = mergeRow(tags, b, { ...b, z: 'keep' }, { ...b, name: 'b' });
    expect(r.row).toEqual({ id: 't1', name: 'b', z: 'keep' });
    expect(r.conflicts).toEqual([]);
    // Whichever side lacks it, and with no base at all.
    expect(mergeRow(tags, b, { ...b, name: 'b' }, { ...b, z: 'keep' }).row).toEqual({ id: 't1', name: 'b', z: 'keep' });
    expect(mergeRow(tags, null, { ...b, z: 'keep' }, { ...b }).row).toEqual({ id: 't1', name: 'a', z: 'keep' });
  });

  it('records a lost property key and treats bad JSON as a plain column', () => {
    const r = mergeRow(
      objects,
      base,
      { ...base, properties: '{"s":"a"}', updated_at: '2026-11-01T12:00:00.000Z' },
      { ...base, properties: '{"s":"b"}', updated_at: '2026-11-01T11:00:00.000Z' },
    );
    expect(r.conflicts).toContainEqual({ column: 'properties', key: 's', lost: 'b' });
    const bad = mergeRow(objects, base, { ...base, properties: 'oops' }, { ...base });
    expect(bad.row.properties).toBe('oops');
  });
});

describe('canonical', () => {
  it('canonicalJson is key-order independent and keeps unicode', () => {
    expect(canonicalJson({ b: 1, a: 'é🙂漢' })).toBe(canonicalJson({ a: 'é🙂漢', b: 1 }));
    expect(canonicalJson({ b: 1, a: 'é🙂漢' })).toContain('é🙂漢');
  });

  it('rowHash is hex sha-256 and null is deleted', async () => {
    expect(await rowHash(null)).toBe('deleted');
    const h = await rowHash({ a: 1, b: { d: 1, c: 2 } });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await rowHash({ b: { c: 2, d: 1 }, a: 1 })).toBe(h);
  });
});
