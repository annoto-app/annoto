import { describe, expect, it } from 'vitest';
import type { SqlClient } from './SqlClient';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { DATA_FORMAT, NewerDataError, checkDataFormat } from './dataFormat';

const format = async (db: SqlClient) => (await db.select<{ user_version: number }>('PRAGMA user_version'))[0].user_version;
const tables = async (db: SqlClient) => (await db.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).length;

describe('data format stamp', () => {
  it('a new database gets this version\'s format', async () => {
    const db = createTestClient();
    await runMigrations(db);
    expect(await format(db)).toBe(DATA_FORMAT);
  });

  it('a database from Annoto 0.2.2 or older (never stamped) opens and gets the stamp', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await db.execute('PRAGMA user_version = 0');
    await runMigrations(db);
    expect(await format(db)).toBe(DATA_FORMAT);
  });

  it('a device joining a vault stamps its database too', async () => {
    const db = createTestClient();
    await runMigrations(db, { schemaOnly: true });
    expect(await format(db)).toBe(DATA_FORMAT);
  });

  it('a database a newer Annoto wrote is refused before anything is written, and keeps its stamp', async () => {
    const db = createTestClient();
    await db.execute(`PRAGMA user_version = ${DATA_FORMAT + 1}`);

    const error = await runMigrations(db).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NewerDataError);
    expect(error).toMatchObject({ format: DATA_FORMAT + 1 });
    expect(await tables(db)).toBe(0);
    expect(await format(db)).toBe(DATA_FORMAT + 1);
    await expect(runMigrations(db, { schemaOnly: true })).rejects.toBeInstanceOf(NewerDataError);
  });

  it('checkDataFormat only reads', async () => {
    const db = createTestClient();
    await checkDataFormat(db);
    expect(await format(db)).toBe(0);
    await db.execute(`PRAGMA user_version = ${DATA_FORMAT + 1}`);
    await expect(checkDataFormat(db)).rejects.toBeInstanceOf(NewerDataError);
  });
});
