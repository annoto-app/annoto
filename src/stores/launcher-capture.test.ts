import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { todayIso } from '../lib/date/day';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, repos };
}

const image = { type: 'image', attrs: { attachmentId: 'att1', title: '', caption: '' } };

describe('captureBlock (launcher)', () => {
  it('inbox: creates an inbox page holding the block', async () => {
    const { s, repos } = await setup();
    await s.getState().captureBlock('inbox', 'Screenshot', image);
    const page = s.getState().inboxObjects.find((o) => o.title === 'Screenshot')!;
    expect(page).toBeDefined();
    expect((await repos.objectDocs.get(page.id))!.content).toEqual([image]);
  });

  it('inbox without a block: title-only page, like captureToInbox', async () => {
    const { s, repos } = await setup();
    await s.getState().captureBlock('inbox', 'buy milk', null);
    const page = s.getState().inboxObjects.find((o) => o.title === 'buy milk')!;
    expect(await repos.objectDocs.get(page.id)).toBeNull();
  });

  it("today: appends the block to today's daily note", async () => {
    const { s, repos } = await setup();
    await s.getState().captureBlock('today', 'ignored', image);
    const daily = s.getState().objects.find((o) => o.title === todayIso())!;
    expect((await repos.objectDocs.get(daily.id))!.content!.at(-1)).toEqual(image);
  });

  it('throws instead of swallowing, so the launcher can show the failure', async () => {
    const { s } = await setup();
    await expect(s.getState().captureBlock('inbox', '  ', null)).rejects.toThrow();
  });
});
