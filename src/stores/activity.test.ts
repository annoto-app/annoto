import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { wikilinkNodeJSON } from '../lib/editor/wikilink';

describe('workspace activity snapshot', () => {
  it('loadActivity fills docUpdatedAt and links', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const ws = createWorkspaceStore(repos, pageTypeId);
    await ws.getState().loadObjectTypes();
    const project = await ws.getState().createObjectTitled('Orion Pro', pageTypeId);
    const note = await ws.getState().createObjectTitled('Notes', pageTypeId);
    await ws.getState().saveDoc(note, { type: 'doc', content: [{ type: 'paragraph', content: [wikilinkNodeJSON(project, 'Orion Pro')] }] });
    expect(ws.getState().activity).toBeNull();

    await ws.getState().loadActivity();

    const activity = ws.getState().activity!;
    expect(activity.links).toContainEqual({ sourceObjectId: note, targetObjectId: project });
    expect(activity.docUpdatedAt[note]).toBeDefined();
  });
});
