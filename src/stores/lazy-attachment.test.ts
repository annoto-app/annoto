import { describe, it, expect, vi } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

describe('loadAttachment fallback', () => {
  it('loadAttachment falls back to the fetcher only when the row is missing', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const remote = { id: 'r1', name: 'r.png', mime: 'image/png', size: 1, data: 'QQ==' };
    const fetchMissingAttachment = vi.fn(async () => remote);
    const s = createWorkspaceStore(repos, pageTypeId, { fetchMissingAttachment });
    const id = await repos.attachments.create({ name: 'l.png', mime: 'image/png', size: 1, data: 'QQ==' });
    expect((await s.getState().loadAttachment(id))?.name).toBe('l.png');
    expect(fetchMissingAttachment).not.toHaveBeenCalled();
    expect(await s.getState().loadAttachment('r1')).toEqual(remote);
    expect(fetchMissingAttachment).toHaveBeenCalledWith('r1');
    const plain = createWorkspaceStore(repos, pageTypeId);
    expect(await plain.getState().loadAttachment('zzz')).toBeNull();
  });
});
