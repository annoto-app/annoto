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
  return { s, repos, allTypes };
}

describe('inbox triage store actions', () => {
  it('captureToInbox creates a flagged Page and it appears in inboxObjects, newest first', async () => {
    const { s } = await setup();
    await s.getState().captureToInbox('First capture');
    // Small delay isn't guaranteed by clock, so we rely on createdAt ordering
    await s.getState().captureToInbox('Second capture');
    const inbox = s.getState().inboxObjects;
    expect(inbox.length).toBeGreaterThanOrEqual(2);
    const titles = inbox.map((o) => o.title);
    expect(titles).toContain('First capture');
    expect(titles).toContain('Second capture');
    // Newest-first: Second should come before First
    expect(inbox.findIndex((o) => o.title === 'Second capture'))
      .toBeLessThanOrEqual(inbox.findIndex((o) => o.title === 'First capture'));
    // All must be flagged
    expect(inbox.every((o) => o.inbox)).toBe(true);
  });

  it('inboxObjects is exactly the flagged objects (predicate = o.inbox, issue #59)', async () => {
    const { s, repos } = await setup();
    // Unflagged page — must NOT appear
    await repos.objects.create({ typeId: s.getState().pageTypeId, title: 'Unflagged', inbox: false });
    // Flagged page — MUST appear
    await repos.objects.create({ typeId: s.getState().pageTypeId, title: 'Flagged', inbox: true });
    await s.getState().loadObjects();
    await s.getState().loadInbox();
    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).toContain('Flagged');
    expect(titles).not.toContain('Unflagged');
  });

  it('inboxArchive clears the flag and the item leaves inboxObjects', async () => {
    const { s } = await setup();
    await s.getState().captureToInbox('To archive');
    const before = s.getState().inboxObjects;
    const item = before.find((o) => o.title === 'To archive');
    expect(item).toBeDefined();

    await s.getState().inboxArchive(item!.id);

    const titles = s.getState().inboxObjects.map((o) => o.title);
    expect(titles).not.toContain('To archive');
    // Confirm the object still exists but flag is cleared
    const afterObjects = s.getState().objects;
    const archived = afterObjects.find((o) => o.id === item!.id);
    expect(archived?.inbox).toBe(false);
  });

  it('inboxRestore puts an archived item back into inboxObjects', async () => {
    const { s } = await setup();
    await s.getState().captureToInbox('To restore');
    const item = s.getState().inboxObjects.find((o) => o.title === 'To restore')!;

    await s.getState().inboxArchive(item.id);
    expect(s.getState().inboxObjects.map((o) => o.title)).not.toContain('To restore');

    await s.getState().inboxRestore(item);
    expect(s.getState().error).toBeNull();
    expect(s.getState().inboxObjects.map((o) => o.title)).toContain('To restore');
  });

  it('inboxRestore takes back a type filing: the old type and property values return', async () => {
    const { s, repos } = await setup();
    const personId = await s.getState().createType({ name: 'Person', color: 'violet' });
    const projectId = await s.getState().createType({ name: 'Project', color: 'orange' });
    await s.getState().updateType(projectId, { properties: [{ id: 'lead', name: 'Lead', kind: 'object', targetTypeId: personId }] });
    await s.getState().loadObjectTypes();
    const alexId = await s.getState().createObject(personId, 'Alex Rivera');
    const capture = await repos.objects.create({ typeId: projectId, title: 'Garden shed', inbox: true });
    await s.getState().loadObjects();
    await s.getState().setPropertyValue(capture.id, 'lead', [alexId]);
    await s.getState().loadInbox();
    const before = s.getState().inboxObjects.find((o) => o.id === capture.id)!;

    await s.getState().inboxAssignType(capture.id, s.getState().pageTypeId);
    expect((await repos.relations.findIncoming(alexId)).length).toBe(0);

    await s.getState().inboxRestore(before);

    const back = s.getState().objects.find((o) => o.id === capture.id)!;
    expect(back.typeId).toBe(projectId);
    expect(back.properties).toEqual(before.properties);
    expect(back.inbox).toBe(true);
    expect(s.getState().inboxObjects.map((o) => o.id)).toContain(capture.id);
    expect((await repos.relations.findIncoming(alexId)).map((r) => r.sourceObjectId)).toEqual([capture.id]);
  });

  it('inboxRestore takes back a link filing: the link leaves the other note, its own text stays', async () => {
    const { s, repos } = await setup();
    const targetId = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(targetId, 'Reading list');
    const ownText = { type: 'paragraph', content: [{ type: 'text', text: 'Books for the winter' }] };
    await repos.objectDocs.save(targetId, { type: 'doc', content: [ownText] });
    await s.getState().captureToInbox('Thinking in Systems');
    const before = s.getState().inboxObjects.find((o) => o.title === 'Thinking in Systems')!;

    await s.getState().inboxLinkTo(before.id, targetId);
    await s.getState().inboxRestore(before, targetId);

    expect((await repos.objectDocs.get(targetId))?.content).toEqual([ownText]);
    expect(await repos.links.findBacklinks(before.id)).toEqual([]);
    expect(s.getState().inboxObjects.map((o) => o.id)).toContain(before.id);
  });

  it('inboxAssignType converts the object type AND clears the inbox flag', async () => {
    const { s, repos } = await setup();
    // Create a custom type to assign to
    const customTypeId = await s.getState().createType({ name: 'Note', color: 'blue' });
    await s.getState().loadObjectTypes();

    await s.getState().captureToInbox('Assign me');
    const item = s.getState().inboxObjects.find((o) => o.title === 'Assign me')!;
    expect(item).toBeDefined();
    expect(item.inbox).toBe(true);

    await s.getState().inboxAssignType(item.id, customTypeId);

    // Must no longer be in inbox
    const inboxTitles = s.getState().inboxObjects.map((o) => o.title);
    expect(inboxTitles).not.toContain('Assign me');

    // Object must have new typeId and inbox=false
    const updated = s.getState().objects.find((o) => o.id === item.id);
    expect(updated?.typeId).toBe(customTypeId);
    expect(updated?.inbox).toBe(false);

    // Verify via repo as well
    const fromRepo = await repos.objects.findById(item.id);
    expect(fromRepo?.inbox).toBe(false);
    expect(fromRepo?.typeId).toBe(customTypeId);
  });

  it('inboxLinkTo appends a wikilink to the target doc, updates backlinks index, and clears the inbox flag', async () => {
    const { s, repos } = await setup();

    // Create a target object to link INTO
    const targetId = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(targetId, 'Target Page');

    // Capture the item we want to link FROM
    await s.getState().captureToInbox('Linked capture');
    const capture = s.getState().inboxObjects.find((o) => o.title === 'Linked capture')!;
    expect(capture).toBeDefined();

    await s.getState().inboxLinkTo(capture.id, targetId);

    // Capture must have left the inbox
    const inboxTitles = s.getState().inboxObjects.map((o) => o.title);
    expect(inboxTitles).not.toContain('Linked capture');

    // Capture's inbox flag must be cleared
    const updatedCapture = s.getState().objects.find((o) => o.id === capture.id);
    expect(updatedCapture?.inbox).toBe(false);

    // Target doc must contain a wikilink node pointing at the capture
    const targetDoc = await repos.objectDocs.get(targetId);
    expect(targetDoc).toBeDefined();
    const content = targetDoc!.content ?? [];
    const lastPara = content[content.length - 1];
    expect(lastPara?.type).toBe('paragraph');
    const wikilinkNode = lastPara?.content?.find((n) => n.type === 'wikilink');
    expect(wikilinkNode).toBeDefined();
    expect(wikilinkNode?.attrs?.targetId).toBe(capture.id);

    // Links index must record capture as a backlink of target (target links to capture)
    const backlinks = await repos.links.findBacklinks(capture.id);
    expect(backlinks.some((b) => b.sourceObjectId === targetId)).toBe(true);
  });
});
