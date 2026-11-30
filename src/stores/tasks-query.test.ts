import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  return s;
}

describe('tasks as system surface (no seeded Task type)', () => {
  it('no builtin Task type exists after migrations', async () => {
    const s = await setup();
    expect(s.getState().objectTypes.find((t) => t.isBuiltin && t.name === 'Task')).toBeUndefined();
  });
});
