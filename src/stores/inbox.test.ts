import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const allTypes = await repos.objectTypes.findAll();
  const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, repos };
}

describe('inbox store', () => {
  it('loadInbox only includes flagged (inbox=true) objects', async () => {
    const { s, repos } = await setup();
    // Create an unflagged object — should NOT appear
    const unflaggedId = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(unflaggedId, 'Unflagged');
    // Create a flagged object via repo directly — should appear
    const flagged = await repos.objects.create({
      typeId: s.getState().pageTypeId,
      title: 'Flagged',
      inbox: true,
    });
    await s.getState().loadObjects();
    await s.getState().loadInbox();
    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).toContain('Flagged');
    expect(titles).not.toContain('Unflagged');
    void unflaggedId;
    void flagged;
  });

  it('loadInbox predicate is exactly the stored inbox flag (issue #59)', async () => {
    const { s, repos } = await setup();
    const allTypes = await repos.objectTypes.findAll();
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    // No real code path flags a daily note; if one IS flagged, the badge follows
    // the flag — same predicate as the seeded `inbox` collection view.
    await repos.objects.create({ typeId: dailyTypeId, title: '2026-06-11', inbox: true });
    await repos.objects.create({ typeId: s.getState().pageTypeId, title: 'Normal', inbox: true });
    await s.getState().loadObjects();
    await s.getState().loadInbox();
    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).toContain('Normal');
    expect(titles).toContain('2026-06-11');
  });

  it('captureToInbox creates a flagged object visible in inboxObjects', async () => {
    const { s } = await setup();
    await s.getState().captureToInbox('Buy oat milk');
    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).toContain('Buy oat milk');
  });

  it('captureToInbox ignores empty/whitespace text', async () => {
    const { s } = await setup();
    await s.getState().captureToInbox('   ');
    expect(s.getState().inboxObjects).toHaveLength(0);
  });

  it('loadInbox populates inboxObjects with flagged objects', async () => {
    const { s, repos } = await setup();
    // Flag the object via repo so it appears
    await repos.objects.create({
      typeId: s.getState().pageTypeId,
      title: 'Floating',
      inbox: true,
    });
    await s.getState().loadObjects();
    await s.getState().loadInbox();
    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).toContain('Floating');
  });

  it('an object with inbox=false does not appear after loadInbox', async () => {
    const { s, repos } = await setup();
    const obj = await repos.objects.create({
      typeId: s.getState().pageTypeId,
      title: 'ArchiveCopy',
      inbox: true,
    });
    await repos.objects.update(obj.id, { inbox: false });
    await s.getState().loadObjects();
    await s.getState().loadInbox();
    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).not.toContain('ArchiveCopy');
  });
});
