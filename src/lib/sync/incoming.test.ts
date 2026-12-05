// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { DamagedRowError, createVaultKeys, fromB64, sealRow, toB64, type RowPayload, type VaultKeys } from './crypto';
import { SchemaMismatchError, isHeld, openEntry, openPage } from './incoming';
import type { PulledChange } from './protocol';
import { OLDEST_EPOCH, SYNC_EPOCH } from './schemaVersion';
import { SYNCED_TABLES, syncedTable } from './tables';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const COLUMNS = new Map(SYNCED_TABLES.map((t) => [t, t.pk.concat('name', 'doc')]));

let keys: VaultKeys;
beforeAll(async () => {
  ({ keys } = await createVaultKeys('correct horse battery staple', CHEAP_KDF));
});

const tag = { id: 't1', name: 'Home' };
const good: RowPayload = { tbl: 'tags', pk: '["t1"]', op: 'upsert', row: tag, epoch: SYNC_EPOCH };

async function entry(payload: unknown, rowId = 'r1', rev = 3): Promise<PulledChange> {
  const sealed = await sealRow(keys, rowId, payload as RowPayload);
  return { rev, rowId, ciphertext: toB64(sealed), blob: false, device: 'phone' };
}
const open = async (payload: unknown) => {
  const c = await entry(payload);
  return openEntry(keys, c, c.ciphertext!, COLUMNS);
};

describe('openEntry', () => {
  it('opens a well-formed doc', async () => {
    const doc = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"hi","marks":[{"type":"bold"}]}]}]}';
    const got = await open({ tbl: 'object_docs', pk: '["o1"]', op: 'upsert', row: { object_id: 'o1', doc }, epoch: SYNC_EPOCH });
    expect(isHeld(got)).toBe(false);
  });

  it('opens a well-formed upsert and keeps only the local columns', async () => {
    const got = await open({ ...good, row: { ...tag, newer: 'x' } });
    expect(isHeld(got)).toBe(false);
    expect(got).toMatchObject({ rev: 3, rowId: 'r1', pk: ['t1'], row: tag, unknown: { newer: 'x' }, cascadeOf: null });
  });

  it('opens a delete with its cascade parent', async () => {
    const cascadeOf = { tbl: 'objects', pk: '["o1"]' };
    const got = await open({ tbl: 'object_tags', pk: '["o1","t1"]', op: 'delete', row: null, epoch: SYNC_EPOCH, cascadeOf });
    expect(got).toMatchObject({ row: null, cascadeOf: { t: syncedTable('objects'), pk: ['o1'] } });
  });

  it.each([
    ['a pk of the wrong length', { ...good, pk: '["t1","extra"]' }],
    ['a pk that is not JSON', { ...good, pk: 'not json' }],
    ['a pk that is not a string', { ...good, pk: ['t1'] }],
    ['a pk that is not an array', { ...good, pk: '{"id":"t1"}' }],
    ['a pk that disagrees with the row', { ...good, pk: '["t2"]' }],
    ['an upsert with row null', { ...good, row: null }],
    ['an upsert with a row that is an array', { ...good, row: [tag] }],
    ['a delete with a row', { ...good, op: 'delete', row: tag }],
    ['an unknown op', { ...good, op: 'merge' }],
    ['a missing tbl', { ...good, tbl: undefined }],
    ['a cascadeOf that is not an object', { ...good, op: 'delete', row: null, cascadeOf: 'objects' }],
    ['a cascadeOf with a bad pk', { ...good, op: 'delete', row: null, cascadeOf: { tbl: 'objects', pk: '["o1","x"]' } }],
    ['a cascadeOf with a pk that is not JSON', { ...good, op: 'delete', row: null, cascadeOf: { tbl: 'objects', pk: '{' } }],
    ['a cascadeOf without a table', { ...good, op: 'delete', row: null, cascadeOf: { pk: '["o1"]' } }],
  ])('reports %s damaged', async (_name, payload) => {
    await expect(open(payload)).rejects.toBeInstanceOf(DamagedRowError);
  });

  it.each([
    ['not JSON', '{'],
    ['not a doc', '{"type":"paragraph"}'],
    ['content that is not an array', '{"type":"doc","content":"text"}'],
    ['a node without a type', '{"type":"doc","content":[{"content":[]}]}'],
    ['text that is not a string', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":3}]}]}'],
  ])('reports a pulled doc with %s damaged, so it never reaches a walker', async (_name, doc) => {
    const payload = { tbl: 'object_docs', pk: '["o1"]', op: 'upsert', row: { object_id: 'o1', doc }, epoch: SYNC_EPOCH };
    await expect(open(payload)).rejects.toBeInstanceOf(DamagedRowError);
  });

  it.each([
    ['a non-integer epoch', 1.5],
    ['a negative epoch', -1],
    ['a string epoch', '1'],
    ['a missing epoch', undefined],
    ['a null epoch', null],
  ])('reports %s damaged', async (_name, epoch) => {
    await expect(open({ ...good, epoch })).rejects.toBeInstanceOf(DamagedRowError);
  });

  it('reports a payload that is not an object damaged', async () => {
    await expect(open(null)).rejects.toBeInstanceOf(DamagedRowError);
    await expect(open([good])).rejects.toBeInstanceOf(DamagedRowError);
  });

  it('reports ciphertext that is not base64 or does not authenticate damaged', async () => {
    const c = await entry(good);
    await expect(openEntry(keys, c, '***not base64***', COLUMNS)).rejects.toBeInstanceOf(DamagedRowError);
    const bytes = fromB64(c.ciphertext!);
    bytes[bytes.length - 1] ^= 1;
    await expect(openEntry(keys, c, toB64(bytes), COLUMNS)).rejects.toBeInstanceOf(DamagedRowError);
    await expect(openEntry(keys, { ...c, rowId: 'other' }, c.ciphertext!, COLUMNS)).rejects.toBeInstanceOf(DamagedRowError);
  });

  it('holds an entry for an unknown table, applying nothing', async () => {
    expect(await open({ ...good, tbl: 'future_table' })).toEqual({ held: 'unknown table', rowId: 'r1', device: 'phone' });
  });

  it('holds a cascaded delete whose parent table is unknown', async () => {
    const cascadeOf = { tbl: 'future_table', pk: '["f1"]' };
    const got = await open({ ...good, op: 'delete', row: null, cascadeOf });
    expect(got).toEqual({ held: 'unknown table', rowId: 'r1', device: 'phone' });
  });

  it('opens an entry from an older epoch it still reads, as Annoto 0.2.x writes them', async () => {
    expect(OLDEST_EPOCH).toBe(1);
    const got = await open({ ...good, epoch: OLDEST_EPOCH });
    expect(!isHeld(got) && got.row).toEqual(tag);
  });

  it('holds an entry from before the oldest epoch it reads, whatever its shape', async () => {
    expect(await open({ epoch: OLDEST_EPOCH - 1, shape: 'of another epoch' })).toEqual({
      held: 'outdated',
      rowId: 'r1',
      device: 'phone',
    });
  });

  it('refuses an entry from a higher epoch, whatever its shape', async () => {
    await expect(open({ epoch: SYNC_EPOCH + 1, shape: 'of another epoch' })).rejects.toBeInstanceOf(SchemaMismatchError);
  });
});

describe('openPage', () => {
  it('lists damaged entries, skips them, and keeps the rest and held ones in order', async () => {
    const changes = [
      await entry(good, 'ok'),
      await entry({ ...good, pk: '["t2"]' }, 'bad'),
      { ...(await entry(good, 'blob')), ciphertext: null, blob: true },
      await entry({ ...good, tbl: 'future_table' }, 'future'),
    ];
    const damaged: string[] = [];

    const opened = await openPage(keys, changes, damaged, COLUMNS);

    expect(damaged).toEqual(['bad']);
    expect(opened.map((o) => o.rowId)).toEqual(['ok', 'future']);
    expect(isHeld(opened[1])).toBe(true);
  });

  it('throws on a higher epoch, so nothing from the page applies', async () => {
    const changes = [await entry(good, 'ok'), await entry({ epoch: SYNC_EPOCH + 1 }, 'newer')];
    await expect(openPage(keys, changes, [], COLUMNS)).rejects.toBeInstanceOf(SchemaMismatchError);
  });
});
