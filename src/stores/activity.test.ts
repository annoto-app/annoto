import { describe, it, expect, vi } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { wikilinkNodeJSON } from '../lib/editor/wikilink';
import type { ProseMirrorJSON } from '../types/domain';

const linkTo = (id: string, label: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [wikilinkNodeJSON(id, label)] }] });

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjectTypes();
  const project = await ws.getState().createObjectTitled('Orion Pro', pageTypeId);
  const note = await ws.getState().createObjectTitled('Notes', pageTypeId);
  await ws.getState().saveDoc(note, linkTo(project, 'Orion Pro'));
  const reads = vi.spyOn(repos.links, 'allEdges');
  return { db, ws, project, note, pageTypeId, reads };
}

describe('workspace activity snapshot', () => {
  it('loadActivity fills docUpdatedAt and links', async () => {
    const { ws, project, note } = await setup();
    expect(ws.getState().activity).toBeNull();

    await ws.getState().loadActivity();

    const activity = ws.getState().activity!;
    expect(activity.links).toContainEqual({ sourceObjectId: note, targetObjectId: project });
    expect(activity.docUpdatedAt[note]).toBeDefined();
  });

  it('reads the workspace again only when a doc or a link changed since', async () => {
    const { ws, reads } = await setup();
    await ws.getState().loadActivity();
    const first = ws.getState().activity;

    await ws.getState().loadActivity();
    await ws.getState().loadActivity();

    expect(reads).toHaveBeenCalledTimes(1);
    expect(ws.getState().activity).toBe(first); // same object: the Home has nothing to redo
  });

  it('sees a saved doc, a deleted object and a doc changed outside the app (a sync pull)', async () => {
    const { db, ws, project, note, pageTypeId } = await setup();
    await ws.getState().loadActivity();

    const other = await ws.getState().createObjectTitled('Standup', pageTypeId);
    await ws.getState().saveDoc(other, linkTo(project, 'Orion Pro'));
    await ws.getState().loadActivity();
    expect(ws.getState().activity!.links).toContainEqual({ sourceObjectId: other, targetObjectId: project });

    await ws.getState().deleteObject(other);
    await ws.getState().loadActivity();
    expect(ws.getState().activity!.links).not.toContainEqual({ sourceObjectId: other, targetObjectId: project });

    // A pulled edit keeps its own, older time: still a change.
    await db.execute('UPDATE object_docs SET updated_at = ? WHERE object_id = ?', ['2026-01-02T03:04:05.006Z', note]);
    await ws.getState().loadActivity();
    expect(ws.getState().activity!.docUpdatedAt[note]).toBe('2026-01-02T03:04:05.006Z');
  });

  it('tells apart edit times one millisecond apart', async () => {
    const { db, note } = await setup();
    const base = Date.parse('2026-12-05T04:35:59.000Z');
    const stamps = new Set<string>();
    for (let ms = 0; ms < 200; ms++) {
      await db.execute('UPDATE object_docs SET updated_at = ? WHERE object_id = ?', [new Date(base + ms).toISOString(), note]);
      stamps.add(await createRepos(db).links.activityStamp());
    }
    expect(stamps.size).toBe(200);
  });
});
