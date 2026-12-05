import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

async function freshStore() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  return { store, repos };
}

const wikilinkDoc = (targetId: string, label: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId, label } }] }],
});
const todoDoc = (taskId: string, text: string, checked = false) => ({
  type: 'doc',
  content: [{ type: 'taskList', content: [
    { type: 'taskItem', attrs: { id: taskId, checked }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  ] }],
});

describe('type templates', () => {
  it("today's never-written daily note starts from the template; a past day stays blank", async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const { todayIso } = await import('../lib/date/day');
    await store.getState().ensureDaily(todayIso());
    await store.getState().ensureDaily('2000-01-01');
    const byTitle = (t: string) => store.getState().objects.find((o) => o.title === t)!;
    const today = await store.getState().getDoc(byTitle(todayIso()).id);
    expect(JSON.stringify(today)).toContain('Notes'); // in every weekday's template (Monday's is the weekly review)
    expect(await repos.objectDocs.get(byTitle(todayIso()).id)).not.toBeNull(); // persisted
    const past = await store.getState().getDoc(byTitle('2000-01-01').id);
    expect(JSON.stringify(past)).not.toContain('Notes');
  });

  it("the template's empty Focus todos do not show up as tasks", async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const { todayIso } = await import('../lib/date/day');
    await store.getState().ensureDaily(todayIso());
    const daily = store.getState().objects.find((o) => o.title === todayIso())!;
    await store.getState().getDoc(daily.id);
    await store.getState().loadTasks();
    expect(store.getState().tasks.filter((t) => t.objectId === daily.id)).toEqual([]);
  });
});

describe('workspace store', () => {
  // DELETED: 'createPage adds an object and selects it'
  // Reason: the "selects it" assertion read removed `activeObjectId` state. The core behavior
  // (createObject creates an object) is covered by 'createObject creates and selects an object
  // of the given type' and 'createPage still creates a Page object' below.

  // DELETED: 'selectObject loads the object doc into activeDoc'
  // Reason: exclusively tested removed `activeDoc` state. `getDoc(id)` is the replacement
  // (covered by 'read-only getters return derived data without touching global state').

  it('saveDoc persists, syncs wikilinks, and refreshes backlinks', async () => {
    const { store, repos } = await freshStore();
    const a = await store.getState().createObject(store.getState().pageTypeId); // object A
    await store.getState().loadObjects();
    const aObj = store.getState().objects.find((o) => o.id === a)!;
    const b = await store.getState().createObject(store.getState().pageTypeId); // object B
    await store.getState().loadObjects();
    await store.getState().saveDoc(b, wikilinkDoc(aObj.id, aObj.title)); // B links to A
    // persisted
    expect((await repos.objectDocs.get(b))?.content?.[0].content?.[0].type).toBe('wikilink');
    // backlinks derived
    const back = await repos.links.findBacklinks(a);
    expect(back).toHaveLength(1);
    expect(back[0].sourceObjectId).toBe(b);
    expect(back[0]).not.toHaveProperty('sourceBlockId');
  });

  it('saveDoc re-derives tasks from the doc', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().saveDoc(id, todoDoc('t1', 'ship'));
    expect(store.getState().tasks.map((t) => t.taskId)).toContain('t1');
  });

  it('cycleTodo advances state in the object doc', async () => {
    const { store, repos } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().saveDoc(id, todoDoc('t1', 'ship', false));
    // open → doing
    await store.getState().cycleTodo('t1');
    expect(store.getState().tasks.find((t) => t.taskId === 't1')!.state).toBe('doing');
    const docDoing = await repos.objectDocs.get(id);
    expect(docDoing?.content?.[0].content?.[0].attrs?.checked).toBe(false);
    // doing → done
    await store.getState().cycleTodo('t1');
    expect(store.getState().tasks.find((t) => t.taskId === 't1')!.state).toBe('done');
    const docDone = await repos.objectDocs.get(id);
    expect(docDone?.content?.[0].content?.[0].attrs?.checked).toBe(true);
  });

  it('deleteObject removes it from the objects list', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().deleteObject(id);
    expect(store.getState().objects).toHaveLength(0);
  });

  it('a meeting deleted for good takes its recorded audio, and leaves an image another note still shows', async () => {
    const { store, repos } = await freshStore();
    const meeting = await store.getState().createObject(store.getState().pageTypeId);
    const other = await store.getState().createObject(store.getState().pageTypeId);
    const audio = await repos.attachments.create({ name: 'Weekly sync.webm', mime: 'audio/webm', size: 3, data: 'AAEC' });
    const image = await repos.attachments.create({ name: 'board.png', mime: 'image/png', size: 3, data: 'AAEC' });
    const imageBlock = { type: 'image', attrs: { attachmentId: image } };
    await repos.objectDocs.save(meeting, { type: 'doc', content: [{ type: 'meetingRecording', attrs: { recordingId: 'r1', attachmentId: audio } }, imageBlock] });
    await repos.objectDocs.save(other, { type: 'doc', content: [imageBlock] });

    await store.getState().deleteObject(meeting);
    expect(await repos.attachments.get(audio)).not.toBeNull(); // in the Trash with it
    await store.getState().deleteForGood([meeting]);

    expect(await repos.attachments.get(audio)).toBeNull();
    expect(await repos.attachments.get(image)).not.toBeNull();
    expect(store.getState().error).toBeNull();
  });

  it("deleting an open page shows no error when its editor flushes a last save", async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().deleteObject(id);
    // The open editor unmounts and saves what it still holds for the deleted id.
    await store.getState().saveDoc(id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft' }] }] });
    expect(store.getState().error).toBeNull();
  });

  // DELETED: 'deleteObject clears incomingRelations when the active source is removed'
  // Reason: asserted `incomingRelations` which was removed store state (driven by selectObject).
  // The underlying repo-level cascade is covered by 'convertObject clears relations when
  // converting to a type without object props'.

  // DELETED: 'deleteObject clears objectTags when the active object is removed'
  // Reason: asserted `objectTags` which was removed store state (driven by selectObject/
  // addTagToActive). No persisted behavior to verify beyond what tag tests cover.

  it('loadObjects populates the list', async () => {
    const { store, repos } = await freshStore();
    await repos.objects.create({ typeId: store.getState().pageTypeId, title: 'Seed' });
    await store.getState().loadObjects();
    expect(store.getState().objects.map((o) => o.title)).toContain('Seed');
  });

  it('renameObject updates the title in the list', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().renameObject(id, 'Renamed');
    expect(store.getState().objects.find((o) => o.id === id)?.title).toBe('Renamed');
  });

  // DELETED: 'loadBacklinks populates backlinks state for the linked object'
  // Reason: `loadBacklinks` method and `backlinks` store state are removed. Use the
  // async getter `getBacklinks(id)` instead (covered by 'read-only getters' test below).

  it('searchObjects returns title matches', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().renameObject(id, 'Findable');
    const hits = await store.getState().searchObjects('find');
    expect(hits.map((o) => o.title)).toContain('Findable');
  });

  // Regression: GH #40 — a [[wikilink]] in an object's body must be FTS-indexed
  // by its display label so the object is found when searching for that label.
  it('FTS search finds an object whose body contains a wikilink label (#40)', async () => {
    const { store } = await freshStore();
    const target = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().renameObject(target, 'Zephyrine');
    const host = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().loadObjects();
    // Host's body references the target only as an inline wikilink, which shows the target's title "Zephyrine".
    await store.getState().saveDoc(host, wikilinkDoc(target, 'Zephyrine'));
    await store.getState().runSearch('Zephyrine');
    expect(store.getState().searchResults.map((h) => h.objectId)).toContain(host);
  });

  it('createObjectTitled creates and returns a page id', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObjectTitled('Brand New');
    expect(typeof id).toBe('string');
    expect(store.getState().objects.find((o) => o.id === id)?.title).toBe('Brand New');
  });

  it('loadObjectTypes populates objectTypes', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    expect(store.getState().objectTypes.map((t) => t.name)).toContain('Page');
  });

  it('createType adds a custom type and returns its id', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const id = await store.getState().createType({ name: 'Book', icon: '📕' });
    expect(typeof id).toBe('string');
    expect(store.getState().objectTypes.find((t) => t.id === id)?.name).toBe('Book');
  });

  it('updateType persists property definitions', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const id = await store.getState().createType({ name: 'Book' });
    await store.getState().updateType(id, { properties: [{ id: 'p1', name: 'Author', kind: 'text' }] });
    expect(store.getState().objectTypes.find((t) => t.id === id)?.properties).toEqual([
      { id: 'p1', name: 'Author', kind: 'text' },
    ]);
  });

  it('deleteType removes an unused custom type', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const id = await store.getState().createType({ name: 'Temp' });
    await store.getState().deleteType(id);
    expect(store.getState().objectTypes.find((t) => t.id === id)).toBeUndefined();
  });

  it('deleteType also removes the type\'s owner-scoped collection defs (no orphans)', async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const typeId = await store.getState().createType({ name: 'Project' });
    // Two contextual (owner-scoped) defs + one top-level def owned by a different type.
    const ownedA = await store.getState().createCollectionDef('Project tasks', typeId);
    const ownedB = await store.getState().createCollectionDef('Project notes', typeId);
    const otherTypeId = await store.getState().createType({ name: 'Person' });
    const otherOwned = await store.getState().createCollectionDef('Person notes', otherTypeId);
    expect(await repos.collectionDefs.listByOwnerType(typeId)).toHaveLength(2);

    await store.getState().deleteType(typeId);

    // Orphan owner-scoped defs of the deleted type are gone.
    expect(await repos.collectionDefs.listByOwnerType(typeId)).toHaveLength(0);
    expect(await repos.collectionDefs.findById(ownedA)).toBeNull();
    expect(await repos.collectionDefs.findById(ownedB)).toBeNull();
    // Defs owned by other types are untouched.
    expect(await repos.collectionDefs.findById(otherOwned)).not.toBeNull();
    expect(await repos.collectionDefs.listByOwnerType(otherTypeId)).toHaveLength(1);
  });

  it('createObject creates an object of the given type and returns its id', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const typeId = await store.getState().createType({ name: 'Book' });
    const id = await store.getState().createObject(typeId);
    const s = store.getState();
    expect(s.objects).toHaveLength(1);
    expect(s.objects[0].typeId).toBe(typeId);
    expect(typeof id).toBe('string');
    expect(s.objects[0].id).toBe(id);
  });

  it('createPage still creates a Page object', async () => {
    const { store } = await freshStore();
    await store.getState().createPage();
    expect(store.getState().objects).toHaveLength(1);
    expect(store.getState().objects[0].typeId).toBe(store.getState().pageTypeId);
  });

  it('setPropertyValue stores a value on the object', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().setPropertyValue(id, 'p1', 'Asimov');
    expect(store.getState().objects.find((o) => o.id === id)?.properties).toEqual({ p1: 'Asimov' });
  });

  it('setPropertyValue with empty clears the key', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().setPropertyValue(id, 'p1', 'x');
    await store.getState().setPropertyValue(id, 'p1', '');
    expect(store.getState().objects.find((o) => o.id === id)?.properties).toBeNull();
  });

  it('setPropertyValue on an object def syncs the relations index', async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const typeId = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(typeId, { properties: [{ id: 'p1', name: 'People', kind: 'object' }] });
    await store.getState().loadObjectTypes();
    const meetingId = await store.getState().createObject(typeId);
    await store.getState().renameObject(meetingId, 'Meeting');
    const alice = await repos.objects.create({ typeId: store.getState().pageTypeId, title: 'Alice' });
    await store.getState().loadObjects();

    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);

    expect(store.getState().objects.find((o) => o.id === meetingId)?.properties).toEqual({ p1: [alice.id] });
    const incoming = await repos.relations.findIncoming(alice.id);
    expect(incoming).toEqual([
      { sourceObjectId: meetingId, sourceObjectTitle: 'Meeting', sourcePropertyId: 'p1' },
    ]);
  });

  it('clearing an object property removes its relation rows', async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const typeId = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(typeId, { properties: [{ id: 'p1', name: 'People', kind: 'object' }] });
    await store.getState().loadObjectTypes();
    const meetingId = await store.getState().createObject(typeId);
    const alice = await repos.objects.create({ typeId: store.getState().pageTypeId, title: 'Alice' });
    await store.getState().loadObjects();

    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);
    await store.getState().setPropertyValue(meetingId, 'p1', []);

    expect(store.getState().objects.find((o) => o.id === meetingId)?.properties).toBeNull();
    expect(await repos.relations.findIncoming(alice.id)).toHaveLength(0);
  });

  it('getIncomingRelations returns incoming relations for a target', async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const typeId = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(typeId, { properties: [{ id: 'p1', name: 'People', kind: 'object' }] });
    await store.getState().loadObjectTypes();
    const meetingId = await store.getState().createObject(typeId);
    await store.getState().renameObject(meetingId, 'Meeting');
    const alice = await repos.objects.create({ typeId: store.getState().pageTypeId, title: 'Alice' });
    await store.getState().loadObjects();
    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);

    const incoming = await store.getState().getIncomingRelations(alice.id);
    expect(incoming).toEqual([
      { sourceObjectId: meetingId, sourceObjectTitle: 'Meeting', sourcePropertyId: 'p1' },
    ]);
  });

  it('scalar property updates do not write to the relations table', async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const typeId = await store.getState().createType({ name: 'Book' });
    await store.getState().updateType(typeId, { properties: [{ id: 'p1', name: 'Author', kind: 'text' }] });
    await store.getState().loadObjectTypes();
    const bookId = await store.getState().createObject(typeId);
    await store.getState().setPropertyValue(bookId, 'p1', 'Asimov');
    const rows = await repos.objects.findAll();
    expect(rows.find((o) => o.id === bookId)?.properties).toEqual({ p1: 'Asimov' });
  });

  it('convertObject changes the type and carries the mapped value', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const bookType = await store.getState().createType({ name: 'Book' });
    await store.getState().updateType(bookType, { properties: [{ id: 'b1', name: 'Author', kind: 'text' }] });
    const noteType = await store.getState().createType({ name: 'Note' });
    await store.getState().updateType(noteType, { properties: [{ id: 'n1', name: 'Author', kind: 'text' }] });
    await store.getState().loadObjectTypes();
    const id = await store.getState().createObject(bookType);
    await store.getState().setPropertyValue(id, 'b1', 'Asimov');

    await store.getState().convertObject(id, noteType, { n1: 'b1' });

    const obj = store.getState().objects.find((o) => o.id === id)!;
    expect(obj.typeId).toBe(noteType);
    expect(obj.properties).toEqual({ n1: 'Asimov' });
  });

  it('convertObject clears relations when converting to a type without object props', async () => {
    const { store, repos } = await freshStore();
    await store.getState().loadObjectTypes();
    const meetingType = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(meetingType, { properties: [{ id: 'p1', name: 'People', kind: 'object' }] });
    const plainType = await store.getState().createType({ name: 'Plain' });
    await store.getState().loadObjectTypes();
    const alice = await repos.objects.create({ typeId: store.getState().pageTypeId, title: 'Alice' });
    await store.getState().loadObjects();
    const meetingId = await store.getState().createObject(meetingType);
    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);
    expect(await repos.relations.findIncoming(alice.id)).toHaveLength(1);

    await store.getState().convertObject(meetingId, plainType, {});

    expect(await repos.relations.findIncoming(alice.id)).toHaveLength(0);
    expect(store.getState().objects.find((o) => o.id === meetingId)?.properties).toBeNull();
  });

  it('loadObjectTypes resolves dailyNoteTypeId to the builtin', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const id = store.getState().dailyNoteTypeId;
    expect(id).toBeTruthy();
    expect(store.getState().objectTypes.find((t) => t.id === id)?.name).toBe('Daily Note');
  });

  // DELETED: 'openDaily creates the day note and makes it active'
  // Reason: `openDaily` is removed. It set activeObjectId + navigated — pure navigation state.

  // DELETED: 'openDaily reuses the same note for the same day (no duplicate)'
  // Reason: `openDaily` is removed. The dedup logic (ensureTodayObject) is internal.

  // DELETED: 'openDaily opens a different note for a different day'
  // Reason: `openDaily` is removed. Asserted `activeObjectId` exclusively.

  // DELETED: 'showCalendar switches the view; selectObject returns to the object view'
  // Reason: `showCalendar` and `view` state are both removed (navigation moved to NavContext).

  // DELETED: 'openDaily from the calendar returns to the object view'
  // Reason: `openDaily`, `showCalendar`, and `view` are all removed.

  // DELETED: 'createObject returns to the object view'
  // Reason: `showCalendar` and `view` are both removed.

  // DELETED: 'showDay find-or-creates the daily and opens the day view'
  // Reason: `showDay`, `view`, `selectedDay`, and `activeObjectId` are all removed.

  // DELETED: 'showDay reuses the same daily for the same day'
  // Reason: `showDay` and `activeObjectId` are removed.

  it('createDatedObject creates an object with its first date prop set', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const bookType = await store.getState().createType({ name: 'Book' });
    await store.getState().updateType(bookType, { properties: [{ id: 'due', name: 'Due', kind: 'date' }] });
    await store.getState().loadObjectTypes();
    const id = await store.getState().createDatedObject(bookType, '2026-06-07');
    const s = store.getState();
    const obj = s.objects.find((o) => o.id === id)!;
    expect(obj.typeId).toBe(bookType);
    expect(obj.properties).toEqual({ due: '2026-06-07' });
  });

  // DELETED: 'addTagToActive tags the active object and tracks it in objectTags + tags'
  // Reason: `addTagToActive` and `objectTags` are removed. Use addTag(id, name) + getObjectTags(id).

  // DELETED: 'addTagToActive dedupes the same name'
  // Reason: `addTagToActive` is removed.

  // DELETED: 'removeTagFromActive removes the tag from the object'
  // Reason: `removeTagFromActive` is removed. Use removeTag(id, tagId).

  // DELETED: 'showTag loads the tag\'s objects and switches to the tag view'
  // Reason: `showTag`, `view`, and `selectedTagId` are all removed.

  // DELETED: 'selectObject refreshes objectTags for the opened object'
  // Reason: `selectObject` and `objectTags` are both removed.

  describe('collection defs', () => {
    it('updateCollectionDef persists source/filter/views patches to the repo', async () => {
      const { store, repos } = await freshStore();
      const pageTypeId = store.getState().pageTypeId;
      const def = await repos.collectionDefs.create({
        name: 'D', icon: null, color: null,
        source: { entity: 'object', typeIds: [pageTypeId] },
        filter: { id: 'g', op: 'and', rules: [] },
        views: [{ id: 'v-list', name: 'List', surface: 'list' }],
      });
      const newFilter = { id: 'g', op: 'and' as const, rules: [{ id: 'r', prop: 'title', cmp: 'contains' as const, value: 'x' }] };
      await store.getState().updateCollectionDef(def.id, { filter: newFilter });
      expect(store.getState().error).toBeNull();
      const reloaded = await repos.collectionDefs.findById(def.id);
      expect(reloaded?.filter.rules).toHaveLength(1);
    });

    it('getCollectionDef resolves an owner-scoped def absent from the collectionDefs slice', async () => {
      const { store } = await freshStore();
      const pageTypeId = store.getState().pageTypeId;
      const id = await store.getState().createCollectionDef('Owned', pageTypeId); // owner-scoped
      expect(store.getState().collectionDefs.find((d) => d.id === id)).toBeUndefined(); // excluded from slice
      expect((await store.getState().getCollectionDef(id))?.name).toBe('Owned'); // but resolvable by id
    });
  });

  it('tagMembership map tracks object -> tag names; addTag/removeTag keep it fresh', async () => {
    const { store } = await freshStore();
    const pageTypeId = store.getState().pageTypeId;
    const obj = await store.getState().createObject(pageTypeId);
    await store.getState().addTag(obj, 'urgent');
    await store.getState().addTag(obj, 'work');
    expect([...(store.getState().tagMembership.get(obj) ?? [])].sort()).toEqual(['urgent', 'work']);
    const tagId = (await store.getState().getObjectTags(obj)).find((t) => t.name === 'work')!.id;
    await store.getState().removeTag(obj, tagId);
    expect(store.getState().tagMembership.get(obj)).toEqual(['urgent']);
  });

  it('catalogVersion increments after a guarded write', async () => {
    const { store } = await freshStore();
    const before = store.getState().catalogVersion;
    await store.getState().createPage();
    expect(store.getState().catalogVersion).toBeGreaterThan(before);
  });

  it('read-only getters return derived data without touching global state', async () => {
    const { store, repos } = await freshStore();
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const a = await repos.objects.create({ typeId: pageTypeId, title: 'A' });
    const b = await repos.objects.create({ typeId: pageTypeId, title: 'B' });
    await store.getState().loadObjects();
    await repos.objectDocs.save(b.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: a.id, label: 'A' } }] }] });
    await repos.links.syncForObject(b.id, [a.id]);
    const back = await store.getState().getBacklinks(a.id);
    expect(back).toHaveLength(1);
    const doc = await store.getState().getDoc(b.id);
    expect(doc).toBeTruthy();
  });

  it('renameObject renames by explicit id', async () => {
    const { store } = await freshStore();
    await store.getState().createPage();
    const id = store.getState().objects[0].id;
    await store.getState().renameObject(id, 'Renamed');
    expect(store.getState().objects.find((o) => o.id === id)!.title).toBe('Renamed');
  });

  describe('objectEmbed link edges', () => {
    /** Doc containing an objectEmbed node pointing at targetId. */
    const objectEmbedDoc = (targetId: string) => ({
      type: 'doc',
      content: [{ type: 'objectEmbed', attrs: { objectId: targetId } }],
    });

    it('saveDoc with an objectEmbed node counts as a backlink from the host to the target', async () => {
      const { store, repos } = await freshStore();
      await store.getState().loadObjectTypes();
      // Create target object
      const target = await store.getState().createObject(store.getState().pageTypeId);
      await store.getState().renameObject(target, 'Target');
      // Create host object with an objectEmbed pointing at target
      const host = await store.getState().createObject(store.getState().pageTypeId);
      await store.getState().renameObject(host, 'Host');
      await store.getState().saveDoc(host, objectEmbedDoc(target));

      const backlinks = await repos.links.findBacklinks(target);
      expect(backlinks.some((b) => b.sourceObjectId === host)).toBe(true);
    });
  });
});

describe('an object property naming a deleted object', () => {
  it('editing another property still saves, with no foreign key error', async () => {
    const { store } = await freshStore();
    await store.getState().loadObjectTypes();
    const projectType = await store.getState().createType({ name: 'Project' });
    await store.getState().updateType(projectType, { properties: [{ id: 'owner', name: 'Owner', kind: 'object' }, { id: 'note', name: 'Note', kind: 'text' }] });
    const person = await store.getState().createObjectTitled('Ines');
    const project = await store.getState().createObject(projectType);
    await store.getState().setPropertyValue(project, 'owner', [person]);
    await store.getState().deleteObject(person);

    await store.getState().setPropertyValue(project, 'note', 'Kickoff on Monday');

    expect(store.getState().error).toBeNull();
    expect(store.getState().objects.find((o) => o.id === project)?.properties?.note).toBe('Kickoff on Monday');
  });
});
