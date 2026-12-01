// @vitest-environment node
// Deleted audio must leave the database file, not wait in its free pages (readable) while the file never shrinks.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createAttachmentRepo } from './AttachmentRepo';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'annoto-compact-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const RUN_OF_Z = Buffer.alloc(3072, 'Z'); // an overflow page holds 4092 bytes after its 4-byte link
const autoVacuum = async (db: ReturnType<typeof createTestClient>) =>
  (await db.select<{ auto_vacuum: number }>('PRAGMA auto_vacuum'))[0].auto_vacuum;

describe('compacting the database', () => {
  it('a deleted recording leaves the file, and the file shrinks back', async () => {
    const path = join(dir, 'annoto.db');
    const db = createTestClient(path);
    await db.execute('PRAGMA synchronous = OFF'); // a test file needs no fsync
    await runMigrations(db);
    const repo = createAttachmentRepo(db);
    const before = readFileSync(path).length;
    const id = await repo.create({ name: 'Weekly sync.webm', mime: 'audio/webm', size: 1_500_000, data: 'Z'.repeat(2_000_000) });
    expect(readFileSync(path).includes(RUN_OF_Z)).toBe(true);

    await repo.deleteUnused([id]);

    const file = readFileSync(path);
    // At most the part a leaf page held (under a page) stays until a write reuses it; the 2 MB of overflow is gone.
    expect(file.filter((b) => b === 0x5a).length).toBeLessThan(4096);
    expect(file.length).toBeLessThanOrEqual(before + 64 * 1024);
  });

  it('a database from before switches to incremental auto-vacuum at start', async () => {
    const db = createTestClient(join(dir, 'annoto.db'));
    await db.execute('CREATE TABLE early (id TEXT)'); // a file with tables keeps its auto_vacuum until a VACUUM
    expect(await autoVacuum(db)).toBe(0);
    await runMigrations(db);
    expect(await autoVacuum(db)).toBe(2);
  });
});
