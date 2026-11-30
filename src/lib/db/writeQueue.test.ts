import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { withWriteQueue } from './writeQueue';

describe('withWriteQueue', () => {
  it('runs the body and returns its result', async () => {
    const db = createTestClient();
    await db.execute('CREATE TABLE t (id INTEGER)');
    const result = await withWriteQueue(db, async () => {
      await db.execute('INSERT INTO t (id) VALUES (1)');
      return 42;
    });
    expect(result).toBe(42);
    expect(await db.select('SELECT id FROM t')).toHaveLength(1);
  });

  it('serializes overlapping calls instead of interleaving them', async () => {
    const db = createTestClient();
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = withWriteQueue(db, async () => {
      order.push('first:start');
      await gate;
      order.push('first:end');
    });
    const second = withWriteQueue(db, async () => {
      order.push('second:start');
    });
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first:start', 'first:end', 'second:start']);
  });

  it('a failed body propagates its error but does not wedge the queue', async () => {
    const db = createTestClient();
    await db.execute('CREATE TABLE t (id INTEGER)');
    await expect(
      withWriteQueue(db, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await withWriteQueue(db, () => db.execute('INSERT INTO t (id) VALUES (2)'));
    expect(await db.select('SELECT id FROM t')).toHaveLength(1);
  });

  it('never issues transaction statements (raw BEGIN strands a pooled connection)', async () => {
    const sent: string[] = [];
    const recording = {
      execute: async (sql: string) => {
        sent.push(sql);
      },
      select: async <T>() => [] as T[],
    };
    await withWriteQueue(recording, () => recording.execute('INSERT INTO t VALUES (1)'));
    expect(sent).toEqual(['INSERT INTO t VALUES (1)']);
  });
});
