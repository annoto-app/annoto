import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';

describe('createRepos', () => {
  it('exposes all three repos over one client', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    expect(typeof repos.objectTypes.findAll).toBe('function');
    expect(typeof repos.objects.create).toBe('function');
    expect(typeof repos.blocks.findByObject).toBe('function');
    expect((await repos.objectTypes.findAll()).map((t) => t.name)).toContain('Page');
  });

  it('exposes the links repo', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    expect(typeof repos.links.findBacklinks).toBe('function');
  });
});
