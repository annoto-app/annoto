// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { createFeedStore } from '../../stores/useFeedStore';
import { todayIso } from '../date/day';
import type { ProseMirrorJSON } from '../../types/domain';
import { reloadAfterSync } from './reload';

const todoDoc = (taskId: string, text: string): ProseMirrorJSON => ({
  type: 'doc',
  content: [
    {
      type: 'taskList',
      content: [{ type: 'taskItem', attrs: { id: taskId, checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }],
    },
  ],
});

async function stores() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const workspace = createWorkspaceStore(repos, pageTypeId);
  const s = workspace.getState();
  for (const load of [s.loadObjects, s.loadObjectTypes, s.loadTags, s.loadHabitCheckins, s.loadCollectionDefs, s.loadTasks, s.loadInbox]) await load();
  const feed = createFeedStore(repos.feed, {
    captureBlock: s.captureBlock, loadTasks: s.loadTasks, today: todayIso, runRefresh: async () => {},
    enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 15 }),
  });
  await feed.getState().load();
  return { repos, pageTypeId, workspace, feed };
}

describe('reloadAfterSync', () => {
  it('reloads every store slice a pull can change', async () => {
    const { repos, pageTypeId, workspace, feed } = await stores();

    // Rows written behind the stores' back, as a pull writes them.
    const note = await repos.objects.create({ typeId: pageTypeId, title: 'Pulled note' });
    await repos.objects.create({ typeId: pageTypeId, title: 'Pulled capture', inbox: true });
    await repos.objectDocs.save(note.id, todoDoc('t-1', 'Call the bank'));
    const type = await repos.objectTypes.create({ name: 'Book' });
    await repos.tags.findOrCreate('reading');
    await repos.habits.setCheckin('2026-11-07', 'h-1', true);
    const def = await repos.collectionDefs.create({
      name: 'Reading list', icon: null, color: null, source: { entity: 'object', typeIds: 'any' },
      filter: { id: 'g', op: 'and', rules: [] }, views: [{ id: 'v-list', name: 'List', surface: 'list' }],
    });
    const loadFeed = vi.spyOn(feed.getState(), 'load');

    await reloadAfterSync(workspace, feed);

    const s = workspace.getState();
    expect(s.objects.map((o) => o.title)).toEqual(expect.arrayContaining(['Pulled note', 'Pulled capture']));
    expect(s.inboxObjects.map((o) => o.title)).toContain('Pulled capture');
    expect(s.tasks.map((t) => t.text)).toContain('Call the bank');
    expect(s.objectTypes.map((t) => t.id)).toContain(type.id);
    expect(s.tags.map((t) => t.name)).toContain('reading');
    expect(s.habitCheckins.size).toBe(1);
    expect(s.collectionDefs.map((c) => c.id)).toContain(def.id);
    expect(loadFeed).toHaveBeenCalledTimes(1);
  });

  it('makes only the editor of a note whose doc a pull changed reload', async () => {
    const { workspace, feed } = await stores();
    const before = workspace.getState().docReplacedVersion;

    await reloadAfterSync(workspace, feed);
    expect(workspace.getState().docReplacedVersion).toBe(before);

    await reloadAfterSync(workspace, feed, { changedDocIds: ['n1'] });
    expect(workspace.getState().docReplacedVersion).toBe(before + 1);
    expect(workspace.getState().docReplacedIds).toEqual(['n1']);
  });
});
