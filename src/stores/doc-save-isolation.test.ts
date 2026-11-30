import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { paragraphDoc } from '../lib/editor/content';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const a = await store.getState().createObject(pageTypeId);
  const b = await store.getState().createObject(pageTypeId);
  await store.getState().loadObjects();
  return { store, repos, a, b };
}

describe('doc save isolation (saveDoc binds to an explicit object id)', () => {
  it('a save attributed to object A does NOT leak into the active object B', async () => {
    const { store, repos, a, b } = await setup();

    // A's editor flushes A's content AFTER user has moved to B — must land on A, not B.
    const docA = paragraphDoc('daily note body');
    await store.getState().saveDoc(a, docA);

    const savedA = await repos.objectDocs.get(a);
    const savedB = await repos.objectDocs.get(b);
    expect(savedA?.content?.[0].content?.[0].text).toBe('daily note body');
    // B must be untouched (its own empty doc), NOT A's content.
    const bText = savedB?.content?.[0].content?.[0]?.text;
    expect(bText).not.toBe('daily note body');
  });

  // DELETED: 'saveDoc updates activeDoc only when the saved object is the active one'
  // Reason: it exclusively tested `activeDoc` which is removed store state. No behavioral
  // assertion about persistence remains — the full intent is covered by test 1 above.
});
