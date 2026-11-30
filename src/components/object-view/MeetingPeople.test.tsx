import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos, type Repos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider, useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { createCalendarStore, type CalendarStore } from '../../stores/useCalendarStore';
import { CalendarProvider } from '../../stores/CalendarContext';
import type { CalendarClient } from '../../lib/calendar/client';
import type { Attendee, Occurrence } from '../../lib/calendar/types';
import { PropertyPanel } from './PropertyPanel';

const DAY = '2026-10-19';
const KEY = 'sync@2026-10-19T08:00:00.000Z';
const ATTENDEES: Attendee[] = [{ name: 'Sam Rivera', email: 'j@x.org' }, { name: 'Michael', email: 'm@x.org' }, { name: 'Zoe', email: 'z@x.org' }];
const meeting = (attendees: Attendee[]): Occurrence => ({
  key: KEY, calendarId: 'work', start: new Date(2026, 9, 19, 10).toISOString(), end: new Date(2026, 9, 19, 11).toISOString(), allDay: false,
  title: 'Sync', location: null, description: null, attendees, videoUrl: null,
});
const client: CalendarClient = {
  list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: 'me@x.org' }],
  probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
};

/** The panel of the live note, as ObjectView shows it. */
function Panel({ id }: { id: string }) {
  const object = useWorkspaceSelector((s) => s.objects.find((o) => o.id === id));
  return object ? <PropertyPanel object={object} /> : null;
}

interface Setup { ws: WorkspaceStore; repos: Repos; calendar: CalendarStore; note: string; personTypeId: string; person: Record<string, string> }

/** A Meeting note linked to a cached meeting with `attendees`, Person notes titled `persons`, People empty. */
async function setup({ attendees = ATTENDEES, persons = ['Sam Rivera', 'Michael Grant'], day = DAY } = {}): Promise<Setup> {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const personTypeId = await ws.getState().createType({ name: 'Person' });
  const person: Record<string, string> = {};
  for (const title of persons) person[title] = await ws.getState().createObjectTitled(title, personTypeId);
  const meetingTypeId = await ws.getState().createType({ name: 'Meeting' });
  await ws.getState().updateType(meetingTypeId, { properties: [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'ppl', name: 'People', kind: 'object' }] });
  const note = await ws.getState().createObjectTitled('Sync', meetingTypeId);
  await ws.getState().setPropertyValue(note, 'date', day);
  await repos.calendar.replace('work', [meeting(attendees)], new Date().toISOString());
  await repos.calendar.linkNote(KEY, note);
  const calendar = createCalendarStore(repos.calendar, client, { now: () => new Date() });
  await calendar.getState().load();
  render(<CalendarProvider store={calendar}><NavProvider><WorkspaceProvider store={ws}><Panel id={note} /></WorkspaceProvider></NavProvider></CalendarProvider>);
  return { ws, repos, calendar, note, personTypeId, person };
}

const peopleOf = (ws: WorkspaceStore, id: string) => ws.getState().objects.find((o) => o.id === id)?.properties?.ppl ?? [];

describe('People proposals on a Meeting note', () => {
  it('shows doubts with ?, known people with +, and a new person; Yes links and remembers', async () => {
    const { ws, calendar, note, person } = await setup();
    expect(await screen.findByRole('button', { name: '+ Sam Rivera' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Michael Grant ?' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Is this Michael Grant?' })).getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(peopleOf(ws, note)).toEqual([person['Michael Grant']]));
    expect(calendar.getState().memory.is['m@x.org']).toBe(person['Michael Grant']);
  });

  it('Yes on a new person creates the Person note and links it', async () => {
    const { ws, note, personTypeId } = await setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Zoe ?' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Add Zoe as a new person?' })).getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(ws.getState().objects.some((o) => o.title === 'Zoe' && o.typeId === personTypeId)).toBe(true));
    const zoe = ws.getState().objects.find((o) => o.title === 'Zoe')!.id;
    await waitFor(() => expect(peopleOf(ws, note)).toEqual([zoe]));
  });

  it('No drops the proposal and it does not come back', async () => {
    const { calendar } = await setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Zoe ?' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Add Zoe as a new person?' })).getByRole('button', { name: 'No' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zoe ?' })).toBeNull());
    expect(calendar.getState().memory.refused['z@x.org']).toEqual(['']);
  });

  it('Someone else… picks another Person note, links it and remembers it', async () => {
    const { ws, calendar, note, person } = await setup({ persons: ['Sam Rivera', 'Michael Grant', 'Mike Bianchi'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Michael Grant ?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Someone else…' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Someone else for Michael' }), { target: { value: 'mike' } });
    fireEvent.click(within(screen.getByRole('option', { name: 'Mike Bianchi' })).getByRole('button'));
    await waitFor(() => expect(peopleOf(ws, note)).toEqual([person['Mike Bianchi']]));
    expect(calendar.getState().memory.is['m@x.org']).toBe(person['Mike Bianchi']);
  });

  it('✕ on a known person leaves them out of this note only', async () => {
    const { calendar, note } = await setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Not in this meeting: Sam Rivera' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '+ Sam Rivera' })).toBeNull());
    expect(calendar.getState().memory.leftOut[note]).toEqual(['j@x.org']);
  });

  it('removing a linked person from the field leaves them out of this note', async () => {
    const { ws, calendar, note } = await setup();
    fireEvent.click(await screen.findByRole('button', { name: '+ Sam Rivera' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Sam Rivera' }));
    await waitFor(() => expect(peopleOf(ws, note)).toEqual([]));
    await waitFor(() => expect(calendar.getState().memory.leftOut[note]).toEqual(['j@x.org']));
    expect(screen.queryByRole('button', { name: '+ Sam Rivera' })).toBeNull();
  });

  it('Escape closes the choice and gives focus back to its chip; after an answer, focus moves to the next chip', async () => {
    await setup();
    const chip = await screen.findByRole('button', { name: 'Zoe ?' });
    chip.focus();
    fireEvent.click(chip);
    fireEvent.keyDown(chip, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Add Zoe as a new person?' })).toBeNull();
    expect(document.activeElement).toBe(chip);
    fireEvent.click(chip);
    fireEvent.click(within(screen.getByRole('group', { name: 'Add Zoe as a new person?' })).getByRole('button', { name: 'No' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zoe ?' })).toBeNull());
    await waitFor(() => expect(document.activeElement?.classList.contains('people-proposal')).toBe(true));
  });

  it('Add all links every known person', async () => {
    const { ws, note, person } = await setup({
      persons: ['Sam Rivera', 'Tom Bianchi'],
      attendees: [{ name: 'Sam Rivera', email: 'j@x.org' }, { name: 'Tom Bianchi', email: 't@x.org' }],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add all 2' }));
    await waitFor(() => expect(peopleOf(ws, note)).toEqual([person['Sam Rivera'], person['Tom Bianchi']]));
  });

  it('more than six proposals fold behind "+N to confirm"', async () => {
    await setup({ persons: [], attendees: 'ABCDEFGH'.split('').map((c) => ({ name: `${c}nna ${c}ianchi`, email: `${c.toLowerCase()}@x.org` })) });
    expect(await screen.findAllByRole('button', { name: / \?$/ })).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: '+2 to confirm' }));
    expect(screen.getAllByRole('button', { name: / \?$/ })).toHaveLength(8);
  });

  it('proposals follow the meeting when a refresh changes its attendees', async () => {
    const { repos, calendar } = await setup();
    await screen.findByRole('button', { name: 'Zoe ?' });
    await repos.calendar.replace('work', [meeting([...ATTENDEES, { name: 'Sara', email: 's@x.org' }])], new Date().toISOString());
    await act(() => calendar.getState().loadDay(DAY));
    expect(await screen.findByRole('button', { name: 'Sara ?' })).toBeInTheDocument();
  });

  it('a note with no meeting shows the plain field', async () => {
    await setup({ day: '2026-10-25' });
    await screen.findByRole('button', { name: 'Add People' });
    expect(screen.queryByRole('button', { name: / \?$/ })).toBeNull();
  });
});
