import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';

describe('Task type demotion + Tasks query removal', () => {
  it('demotes the builtin Task type to a normal custom type, idempotently', async () => {
    const db = createTestClient();
    // Arrange: insert old-shape builtin Task + seeded Tasks query (mirrors the old seed SQL)
    await db.execute(`CREATE TABLE IF NOT EXISTS object_types (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, color TEXT,
      is_builtin INTEGER NOT NULL DEFAULT 0, properties TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`);
    await db.execute(`CREATE TABLE IF NOT EXISTS queries (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      type_id TEXT NOT NULL, filters TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    const taskId = 'old-task-type-id';
    const ts = '2026-01-01T00:00:00.000Z';
    const props = JSON.stringify([
      { id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] },
      { id: 'deadline', name: 'Deadline', kind: 'date' },
    ]);
    await db.execute(
      `INSERT INTO object_types (id, name, icon, color, is_builtin, properties, created_at, updated_at)
       VALUES (?, 'Task', 'square-check', 'green', 1, ?, ?, ?)`,
      [taskId, props, ts, ts],
    );
    await db.execute(
      `INSERT INTO queries (id, name, type_id, filters, created_at) VALUES (?, 'Tasks', ?, '[]', ?)`,
      ['old-tasks-query-id', taskId, ts],
    );

    // Act: run full migrations (which includes demoteTaskType)
    await runMigrations(db);

    const repos = createRepos(db);
    const types = await repos.objectTypes.findAll();
    const taskType = types.find((t) => t.name === 'Task');
    expect(taskType).toBeTruthy();
    expect(taskType!.isBuiltin).toBe(false);

    // Idempotent: second run is a no-op
    await runMigrations(db);
    const types2 = await repos.objectTypes.findAll();
    expect(types2.filter((t) => t.name === 'Task').length).toBe(1);
    expect(types2.find((t) => t.name === 'Task')!.isBuiltin).toBe(false);
  });

  it('removes the seeded Tasks query, idempotently; user queries survive', async () => {
    const db = createTestClient();
    // Run migrations once to get schema + Page type
    await runMigrations(db);
    const repos = createRepos(db);
    // QueryRepo was retired with the legacy query backend (F6c-4); the `queries` table and
    // its removal migration still exist, so this guards them via raw SQL.
    const listQueries = () => db.select<{ id: string; name: string; type_id: string }>('SELECT id, name, type_id FROM queries');

    // The seeded Tasks query should not exist after migration
    expect((await listQueries()).find((q) => q.name === 'Tasks')).toBeUndefined();

    // User query named 'Tasks' with the Page type survives
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    await db.execute(
      `INSERT INTO queries (id, name, type_id, filters, created_at) VALUES ('user-tasks', 'Tasks', ?, '[]', '2026-01-01T00:00:00.000Z')`,
      [pageTypeId],
    );
    expect((await listQueries()).filter((q) => q.name === 'Tasks').length).toBe(1);

    // Run migrations again — the user query should survive (it targets Page, not builtin Task)
    await runMigrations(db);
    const after = await listQueries();
    expect(after.filter((q) => q.name === 'Tasks').length).toBe(1);
    expect(after.find((q) => q.name === 'Tasks')!.type_id).toBe(pageTypeId);
  });

  it('fresh DB: no Task type seeded, no Tasks query seeded', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);

    const types = await repos.objectTypes.findAll();
    expect(types.find((t) => t.name === 'Task')).toBeUndefined();

    const queries = await db.select<{ name: string }>('SELECT name FROM queries');
    expect(queries.find((q) => q.name === 'Tasks')).toBeUndefined();
  });
});
