// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { withWriteQueue } from '../db/writeQueue';
import { withWriteHook } from './writeHook';

describe('withWriteHook', () => {
  it('execute notifies, select does not', async () => {
    const db = createTestClient();
    const onWrite = vi.fn();
    const hooked = withWriteHook(db, onWrite);

    await hooked.execute('CREATE TABLE t (id TEXT PRIMARY KEY)');
    await hooked.execute('INSERT INTO t (id) VALUES (?)', ['a']);
    expect(onWrite).toHaveBeenCalledTimes(2);

    expect(await hooked.select('SELECT id FROM t WHERE id = ?', ['a'])).toEqual([{ id: 'a' }]);
    expect(onWrite).toHaveBeenCalledTimes(2);

    // A statement that fails changed nothing: no notice, and the error reaches the caller.
    await expect(hooked.execute('INSERT INTO t (id) VALUES (?)', ['a'])).rejects.toThrow(/UNIQUE/);
    expect(onWrite).toHaveBeenCalledTimes(2);

    // Writes through the raw client (the sync engine's) are never seen.
    await db.execute('INSERT INTO t (id) VALUES (?)', ['b']);
    expect(onWrite).toHaveBeenCalledTimes(2);
  });

  it('shares the write queue of the client it wraps', async () => {
    const db = createTestClient();
    const hooked = withWriteHook(db, () => {});
    const order: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });

    const first = withWriteQueue(db, async () => {
      order.push('raw start');
      await held;
      order.push('raw end');
    });
    const second = withWriteQueue(hooked, async () => {
      order.push('hooked');
    });
    await Promise.resolve();
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['raw start', 'raw end', 'hooked']);
  });
});
