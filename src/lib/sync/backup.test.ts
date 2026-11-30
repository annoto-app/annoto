// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestClient } from '../db/testClient';
import { backupDatabase } from './backup';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fileDb() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'annoto-backup-')));
  dirs.push(dir);
  return { dir, db: createTestClient(join(dir, 'annoto.db')) };
}

describe('backupDatabase', () => {
  it('copies the whole database beside it, named for the moment it was taken', async () => {
    const { dir, db } = fileDb();
    await db.execute('CREATE TABLE notes(title TEXT)');
    await db.execute("INSERT INTO notes VALUES ('kept')");

    const path = await backupDatabase(db, new Date('2026-11-28T09:55:07.123Z'));

    expect(path).toBe(join(dir, 'annoto-before-sync-2026-11-28T09-55-07.db'));
    const copy = createTestClient(path!);
    expect(await copy.select('SELECT title FROM notes')).toEqual([{ title: 'kept' }]);
  });

  it('has nothing to copy for a database with no file', async () => {
    expect(await backupDatabase(createTestClient())).toBeNull();
  });
});
