import { describe, it, expect } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { EMPTY_MEMORY } from './meetingPeople';
import { EMPTY_PREP, isEmptyPrep, meetingPrep, prepPeople } from './meetingPrep';
import { PREP_DAY, seedPrep } from './prepFixtures';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const seeded = await seedPrep(ws);
  return { ws, ...seeded };
}

describe('meeting prep', () => {
  it('is empty for a meeting with no one Annoto knows', async () => {
    const { ws } = await setup();
    const prep = await meetingPrep(ws.getState(), { personIds: [], day: PREP_DAY, noteId: null });
    expect(prep).toBe(EMPTY_PREP);
    expect(isEmptyPrep(prep)).toBe(true);
  });

  it('lists the earlier meetings with any of the people, newest first; not later ones, nor its own note', async () => {
    const { ws, ada, grace, kickoff, weekly, standup, own } = await setup();
    const prep = await meetingPrep(ws.getState(), { personIds: [ada, grace], day: PREP_DAY, noteId: own });
    expect(prep.meetings).toEqual([
      { id: standup, title: 'Standup', date: '2026-10-15' },
      { id: weekly, title: 'Weekly sync', date: '2026-10-12' },
      { id: kickoff, title: 'Kickoff', date: '2026-10-01' },
    ]);
  });

  it('takes "Last time" from the newest earlier meeting with a summary or a chosen decision', async () => {
    const { ws, ada, grace, weekly, own } = await setup();
    const prep = await meetingPrep(ws.getState(), { personIds: [ada, grace], day: PREP_DAY, noteId: own });
    expect(prep.lastTime).toEqual({ noteId: weekly, title: 'Weekly sync', date: '2026-10-12', summary: 'Ship on Friday. Ada writes the release notes.', decisions: ['Pricing: Tiered'] });
  });

  it('lists open to-dos from their meetings and naming them; done ones and its own note\'s are left out', async () => {
    const { ws, ada, grace, own } = await setup();
    const prep = await meetingPrep(ws.getState(), { personIds: [ada, grace], day: PREP_DAY, noteId: own });
    expect(prep.todos.map((t) => t.text).sort()).toEqual(['Call Grace', 'Draft the release notes', 'Send Ada the slides']);
  });

  it('names a person by first name only while no other Person note shares it', async () => {
    const { ws, ada, personType, own } = await setup();
    expect((await meetingPrep(ws.getState(), { personIds: [ada], day: PREP_DAY, noteId: own })).todos.map((t) => t.text)).toContain('Send Ada the slides');
    await ws.getState().createObjectTitled('Ada Byron', personType);
    expect((await meetingPrep(ws.getState(), { personIds: [ada], day: PREP_DAY, noteId: own })).todos.map((t) => t.text)).not.toContain('Send Ada the slides');
  });

  it('lists notes that link them, without the meetings already listed or later ones', async () => {
    const { ws, ada, roadmap, own } = await setup();
    const prep = await meetingPrep(ws.getState(), { personIds: [ada], day: PREP_DAY, noteId: own });
    expect(prep.notes).toEqual([{ id: roadmap, title: 'Roadmap', date: null }]);
  });

  it('knows who a meeting is with: its note\'s People and the attendees it is sure of, never the person', async () => {
    const { ws, ada, grace, own } = await setup();
    const { objects, objectTypes } = ws.getState();
    const attendees = [{ name: 'A. L.', email: 'ada@example.com' }, { name: 'Me', email: 'me@example.com' }, { name: 'Grace Hopper', email: 'grace@example.com' }];
    expect(prepPeople(attendees, null, objects, objectTypes, EMPTY_MEMORY, new Set(['me@example.com']))).toEqual([ada, grace]);
    expect(prepPeople([], own, objects, objectTypes, EMPTY_MEMORY, new Set())).toEqual([ada]);
  });
});
