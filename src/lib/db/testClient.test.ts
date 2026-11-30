import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';

describe('testClient', () => {
  it('executes DDL/DML and selects rows back', async () => {
    const db = createTestClient();
    await db.execute('CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER)');
    await db.execute('INSERT INTO t (id, n) VALUES (?, ?)', ['a', 1]);
    await db.execute('INSERT INTO t (id, n) VALUES (?, ?)', ['b', 2]);
    const rows = await db.select<{ id: string; n: number }>(
      'SELECT id, n FROM t WHERE n > ? ORDER BY n',
      [1],
    );
    expect(rows).toEqual([{ id: 'b', n: 2 }]);
  });
});
