import { describe, it, expect } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { PropertyDef, ProseMirrorJSON } from '../../types/domain';
import type { Occurrence } from './types';
import { adoptCalendarEventProperty, attachedNotes, findMeetingType, meetingOfNote, noteForOccurrence, openOrCreateMeetingNote, selfAddresses, type NoteLinks } from './meetingNotes';
import { EMPTY_MEMORY } from './meetingPeople';

const DAY = '2026-10-19';
const local = (h: number, m: number) => new Date(2026, 9, 19, h, m).toISOString();
const occ = (extra: Partial<Occurrence> = {}): Occurrence => ({
  key: 'w1@2026-10-19T09:30:00.000Z', calendarId: 'work', start: local(11, 30), end: local(11, 45), allDay: false,
  title: 'BiDaily Standup', location: null, description: null, attendees: [], videoUrl: null, ...extra,
});

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const map: Record<string, string> = {};
  const notes: NoteLinks = { get: () => map, link: async (key, id) => { map[key] = id; } };
  return { ws, repos, notes, map };
}

async function makeType(ws: WorkspaceStore, name: string, properties: PropertyDef[] = []): Promise<string> {
  const id = await ws.getState().createType({ name });
  if (properties.length) await ws.getState().updateType(id, { properties });
  return id;
}

const meetingType = (ws: WorkspaceStore) => findMeetingType(ws.getState().objectTypes)!;
const object = (ws: WorkspaceStore, id: string) => ws.getState().objects.find((o) => o.id === id)!;
const props = (ws: WorkspaceStore, id: string) => object(ws, id).properties ?? {};
const found = (ws: WorkspaceStore, o: Occurrence, map: Record<string, string>) => noteForOccurrence(o, DAY, ws.getState().objects, ws.getState().objectTypes, map);
/** The note's blocks as [type, text] pairs, to read its shape at a glance. */
const shape = (doc: ProseMirrorJSON) => (doc.content ?? []).map((b) => [b.type, JSON.stringify(b).match(/"text":"([^"]*)"/g)?.map((t) => t.slice(8, -1)).join('') ?? '']);
/** Attendees by name, as events cached before emails were kept. */
const who = (...names: string[]) => names.map((name) => ({ name, email: null }));
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('meeting notes', () => {
  it('without a Meeting type, creates one with Date and People, and remembers the meeting out of sight', async () => {
    const { ws, notes, map } = await setup();
    const id = await openOrCreateMeetingNote(ws, notes, occ(), DAY);
    expect(meetingType(ws).properties.map((p) => [p.name, p.kind])).toEqual([['Date', 'date'], ['People', 'object']]);
    expect(object(ws, id).title).toBe('BiDaily Standup');
    expect(Object.values(props(ws, id))).toEqual([DAY]);
    expect(map).toEqual({ 'w1@2026-10-19T09:30:00.000Z': id });
  });

  it("uses the person's Meeting type as it is: attendees with a Person note go to People, never to a relation for Projects", async () => {
    const { ws, notes } = await setup();
    const personType = await makeType(ws, 'Person');
    const projectType = await makeType(ws, 'Project');
    await makeType(ws, 'meeting', [
      { id: 'rel', name: 'Related to', kind: 'object', targetTypeId: projectType },
      { id: 'ppl', name: 'People', kind: 'object' },
      { id: 'date', name: 'Date', kind: 'date' },
    ]);
    const tom = await ws.getState().createObjectTitled('Tom Bianchi', personType);
    const id = await openOrCreateMeetingNote(ws, notes, occ({ attendees: who('tom bianchi', 'Anna Ross') }), DAY);
    expect(meetingType(ws).properties.map((p) => p.name)).toEqual(['Related to', 'People', 'Date']);
    expect(props(ws, id)).toEqual({ ppl: [tom], date: DAY });
  });

  it('writes when and where, who by name, the agenda from the invite, then Notes and Action items', async () => {
    const { ws, notes } = await setup();
    const people = ['Ada Byron', 'Michael', 'Nina', 'Frank', 'Stella', ...Array.from({ length: 19 }, (_, i) => `P${i}`)];
    const id = await openOrCreateMeetingNote(ws, notes, occ({ attendees: who(...people), videoUrl: 'https://meet.google.com/abc-defg-hij', description: 'Round of updates per team.\nBlockers first.' }), DAY);
    const doc = await ws.getState().getDoc(id);
    expect(shape(doc)).toEqual([
      ['paragraph', '11:30–11:45 · Join Google Meet ↗'],
      ['paragraph', 'With Ada Byron, Michael, Nina, Frank, Stella and 19 more'],
      ['heading', 'Agenda'],
      ['paragraph', 'Round of updates per team.'],
      ['paragraph', 'Blockers first.'],
      ['heading', 'Notes'],
      ['bulletList', ''],
      ['heading', 'Action items'],
      ['taskList', ''],
    ]);
    expect(JSON.stringify(doc.content![0])).toContain('"href":"https://meet.google.com/abc-defg-hij"');
  });

  it('a short meeting with a few people and no call or agenda stays short', async () => {
    const { ws, notes } = await setup();
    const id = await openOrCreateMeetingNote(ws, notes, occ({ attendees: who('Tom', 'Sam Rivera') }), DAY);
    expect(shape(await ws.getState().getDoc(id)).slice(0, 3)).toEqual([
      ['paragraph', '11:30–11:45'],
      ['paragraph', 'With Tom and Sam Rivera'],
      ['heading', 'Notes'],
    ]);
  });

  it("with its own template, the Meeting type's template follows the first lines", async () => {
    const { ws, notes } = await setup();
    const typeId = await makeType(ws, 'Meeting', [{ id: 'date', name: 'Date', kind: 'date' }]);
    const template = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Decisions' }] }] };
    await ws.getState().setTypeTemplates(typeId, { templates: [{ id: 't', name: 'Meeting', doc: template }], defaultId: 't' });
    const id = await openOrCreateMeetingNote(ws, notes, occ({ attendees: who('Tom'), description: 'Ignored here' }), DAY);
    expect(shape(await ws.getState().getDoc(id))).toEqual([['paragraph', '11:30–11:45'], ['paragraph', 'With Tom'], ['heading', 'Decisions']]);
  });

  it('opens the same note the second time, and after the meeting moved', async () => {
    const { ws, notes, map } = await setup();
    const id = await openOrCreateMeetingNote(ws, notes, occ(), DAY);
    const count = ws.getState().objects.length;
    expect(await openOrCreateMeetingNote(ws, notes, occ(), DAY)).toBe(id);
    expect(found(ws, occ({ start: local(15, 0), end: local(15, 15) }), map)).toBe(id);
    expect(ws.getState().objects.length).toBe(count);
  });

  it('finds a note written by hand on the same day with the same title, and leaves it as it was', async () => {
    const { ws, repos, notes, map } = await setup();
    const typeId = await makeType(ws, 'Meeting', [{ id: 'date', name: 'Date', kind: 'date' }]);
    const older = await ws.getState().createObjectTitled('BiDaily Standup', typeId);
    await ws.getState().setPropertyValue(older, 'date', DAY);
    await tick();
    const mine = await ws.getState().createObjectTitled(' bidaily  STANDUP', typeId);
    await ws.getState().setPropertyValue(mine, 'date', DAY);
    const before = { ...props(ws, mine) };
    expect(await openOrCreateMeetingNote(ws, notes, occ(), DAY)).toBe(mine);
    expect(props(ws, mine)).toEqual(before);
    expect(await repos.objectDocs.get(mine)).toBeNull();
    // A note already linked to another meeting is not someone else's.
    map.other = mine;
    expect(found(ws, occ(), map)).toBe(older);
  });

  it('Notes links the sure attendees — a remembered email, a full name on one note — and leaves doubts and new people for the field', async () => {
    const { ws, notes } = await setup();
    const personType = await makeType(ws, 'Person');
    const sam = await ws.getState().createObjectTitled('Sam Rivera', personType);
    const tom = await ws.getState().createObjectTitled('Tom Bianchi', personType);
    await ws.getState().createObjectTitled('Michael Grant', personType);
    const memory = { ...EMPTY_MEMORY, is: { 'tom@x.org': tom } };
    const id = await openOrCreateMeetingNote(ws, notes, occ({ attendees: [
      { name: 'Tom', email: 'tom@x.org' }, { name: 'Sam Rivera', email: 'j@x.org' }, { name: 'Michael', email: 'm@x.org' }, { name: 'Alex', email: 'me@x.org' },
    ] }), DAY, { memory, self: new Set(['me@x.org']) });
    const people = meetingType(ws).properties.find((p) => p.name === 'People')!;
    expect(props(ws, id)[people.id]).toEqual([tom, sam]);
  });

  it('a Meeting note finds its meeting: by its link, or by day and title', async () => {
    const { ws, notes, map } = await setup();
    const id = await openOrCreateMeetingNote(ws, notes, occ(), DAY);
    const days = { [DAY]: [occ(), occ({ key: 'other', title: 'Lunch' })] };
    expect(meetingOfNote(id, ws.getState().objects, ws.getState().objectTypes, map, days)?.occ.key).toBe(occ().key);
    expect(meetingOfNote(id, ws.getState().objects, ws.getState().objectTypes, {}, days)?.occ.key).toBe(occ().key);
    expect(meetingOfNote(id, ws.getState().objects, ws.getState().objectTypes, map, {})).toBeNull();
  });

  it("the person's addresses are those of every calendar, lower-cased", () => {
    expect(selfAddresses([{ address: 'Me@Example.com' }, { address: null }, { address: 'me@home.it' }])).toEqual(new Set(['me@example.com', 'me@home.it']));
  });

  it('attachedNotes lists every note that belongs to a meeting of the day', async () => {
    const { ws, notes, map } = await setup();
    const a = await openOrCreateMeetingNote(ws, notes, occ(), DAY);
    const second = occ({ key: 'x', title: 'Review' });
    const b = await openOrCreateMeetingNote(ws, notes, second, DAY);
    expect(attachedNotes([occ(), second, occ({ key: 'y', title: 'No note' })], DAY, ws.getState().objects, ws.getState().objectTypes, map)).toEqual(new Set([a, b]));
  });

  it('adopts the "Calendar event" property an earlier build added: links move out of sight, the property goes', async () => {
    const { ws, notes, map } = await setup();
    const typeId = await makeType(ws, 'Meeting', [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'ev', name: 'Calendar event', kind: 'text' }]);
    const note = await ws.getState().createObjectTitled('BiDaily Standup', typeId);
    await ws.getState().setPropertyValue(note, 'ev', 'w1@2026-10-19T09:30:00.000Z');
    await adoptCalendarEventProperty(ws, notes.link);
    expect(map).toEqual({ 'w1@2026-10-19T09:30:00.000Z': note });
    expect(meetingType(ws).properties.map((p) => p.name)).toEqual(['Date']);
    expect(props(ws, note).ev ?? null).toBeNull();
    await adoptCalendarEventProperty(ws, notes.link);
    expect(meetingType(ws).properties.map((p) => p.name)).toEqual(['Date']);
  });
});
