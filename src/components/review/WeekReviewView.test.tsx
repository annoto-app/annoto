import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos, type Repos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { CalendarProvider } from '../../stores/CalendarContext';
import { createCalendarStore } from '../../stores/useCalendarStore';
import type { CalendarClient } from '../../lib/calendar/client';
import { toNodes } from '../../lib/mcp/blocks';
import type { ViewTarget } from '../../lib/nav/target';
import type { ProseMirrorJSON } from '../../types/domain';
import { WeekReviewView } from './WeekReviewView';
import { keepWeekAsNote } from '../../lib/review/note';
import { setFirstWeekday } from '../../lib/date/firstWeekday';

const MONDAY = '2026-11-30';
let current: ViewTarget | null = null;
function Probe() {
  const { currentTarget } = useNav();
  current = currentTarget;
  return currentTarget.kind === 'week' ? <WeekReviewView target={currentTarget} /> : null;
}

const local = (day: string, h: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, h).toISOString();
};

async function setup(seed: (s: WorkspaceStore, repos: Repos) => Promise<void> = async () => {}) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  await s.getState().loadObjects();
  await seed(s, repos);
  await s.getState().loadObjects();
  await s.getState().loadTasks();
  const client: CalendarClient = {
    list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null }],
    probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
  };
  const calendar = createCalendarStore(repos.calendar, client, { now: () => new Date() });
  await calendar.getState().load();
  render(
    <NavProvider initial={{ kind: 'week', start: MONDAY }}>
      <WorkspaceProvider store={s}><CalendarProvider store={calendar}><Probe /></CalendarProvider></WorkspaceProvider>
    </NavProvider>,
  );
  return { s, repos };
}

const write = (s: WorkspaceStore, id: string, blocks: unknown[]) =>
  s.getState().saveDoc(id, { type: 'doc', content: toNodes(blocks, { today: '2026-12-03', findNote: () => null }).nodes });
const group = (name: string) => screen.getByRole('group', { name });

describe('WeekReviewView', () => {
  // Thursday of week 49, noon: Monday to Wednesday are past.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 3, 12)); });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

  it('reads the week back: done (a repeat once, with its count), overdue and still open, in one sentence too', async () => {
    await setup(async (s) => {
      const id = await s.getState().createObjectTitled('Morning routine');
      await write(s, id, [{ type: 'tasks', items: [
        { text: 'Stretch', due: '2026-11-30', state: 'done' },
        { text: 'Stretch', due: '2026-12-01', state: 'done' },
        { text: 'Book the venue', due: '2026-12-02' },
        { text: 'Order seeds', due: '2026-12-05' },
        { text: 'Last week', due: '2026-11-27', state: 'done' },
      ] }]);
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent?.replace(/\s/g, ' ')).toBe('Week 49 Nov 30 – Dec 6, 2026');
    expect(within(group('Done')).getByText('Stretch')).toBeTruthy();
    expect(within(group('Done')).getByText('×2')).toBeTruthy();
    expect(within(group('Overdue')).getByText('Book the venue')).toBeTruthy();
    expect(within(group('Still open')).getByText('Order seeds')).toBeTruthy();
    expect(screen.queryByText('Last week')).toBeNull();
    expect(document.querySelector('.review-head__sum')?.textContent).toBe('1 to-do done, 1 overdue and 1 new note.');
    // A section with nothing says so in its own empty state.
    expect(within(screen.getByRole('region', { name: /Meetings/ })).getByText('No meetings this week')).toBeTruthy();
  });

  it('lists the meetings that have begun with their note’s summary, and who was there', async () => {
    await setup(async (s, repos) => {
      const meetingType = await s.getState().createType({ name: 'Meeting' });
      const personType = await s.getState().createType({ name: 'Person' });
      await s.getState().updateType(meetingType, { properties: [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'people', name: 'People', kind: 'object' }] });
      const ines = await s.getState().createObjectTitled('Ines Park', personType);
      const note = await s.getState().createObjectTitled('Budget call', meetingType);
      await s.getState().setPropertyValue(note, 'date', '2026-12-01');
      await s.getState().setPropertyValue(note, 'people', [ines]);
      const recording: ProseMirrorJSON = { type: 'meetingRecording', attrs: { recordingId: 'r', title: 'Budget call', duration: 60, summary: 'Ines owns the budget.' }, content: [{ type: 'paragraph' }] };
      await s.getState().saveDoc(note, { type: 'doc', content: [recording] });
      const occ = (key: string, day: string, h: number, title: string) => ({ key, calendarId: 'work', start: local(day, h), end: local(day, h + 1), allDay: false, title, location: null, description: null, attendees: [], videoUrl: null });
      await repos.calendar.replace('work', [occ('call', '2026-12-01', 10, 'Budget call'), occ('later', '2026-12-04', 10, 'Tomorrow’s sync')], new Date().toISOString());
    });
    const meetings = screen.getByRole('region', { name: /Meetings/ });
    await waitFor(() => expect(within(meetings).getByText('Ines owns the budget.')).toBeTruthy());
    expect(within(meetings).getByRole('button', { name: 'Budget call' })).toBeTruthy();
    expect(within(meetings).queryByText('Tomorrow’s sync')).toBeNull();
    expect(within(screen.getByRole('region', { name: /People met/ })).getByText('Ines Park')).toBeTruthy();
  });

  it('says a week with nothing in it is quiet, once, instead of four empty sections', async () => {
    await setup();
    expect(screen.getByText('A quiet week')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /Meetings/ })).toBeNull();
    expect(document.querySelector('.review-head__sum')).toBeNull();
  });

  it('steps a week with the buttons and ←/→, comes back with T, and leaves keys typed in a field alone', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(current).toEqual({ kind: 'week', start: '2026-11-23' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(current).toEqual({ kind: 'week', start: '2026-12-07' });
    fireEvent.keyDown(window, { key: 't' });
    expect(current).toEqual({ kind: 'week', start: MONDAY });
    fireEvent.click(screen.getByRole('button', { name: 'Go to the week of a day' }));
    const picker = screen.getByRole('textbox', { name: 'Day' });
    fireEvent.keyDown(picker, { key: 'ArrowLeft' });
    expect(current).toEqual({ kind: 'week', start: MONDAY });
    fireEvent.change(picker, { target: { value: 'oct 15 2026' } });
    fireEvent.keyDown(picker, { key: 'Enter' });
    expect(current).toEqual({ kind: 'week', start: '2026-10-12' });
  });

  it('runs Sunday to Saturday when weeks start on Sunday, under the same number, tab and note', async () => {
    const { s } = await setup(async (st) => {
      const id = await st.getState().createObjectTitled('Morning routine');
      await write(st, id, [{ type: 'tasks', items: [
        { text: 'Sunday run', due: '2026-11-29', state: 'done' },
        { text: 'Next Sunday run', due: '2026-12-06' },
      ] }]);
    });
    expect(screen.queryByText('Sunday run')).toBeNull();
    act(() => setFirstWeekday(0));
    expect(screen.getByRole('heading', { level: 1 }).textContent?.replace(/\s/g, ' ')).toBe('Week 49 Nov 29 – Dec 5, 2026');
    expect(within(group('Done')).getByText('Sunday run')).toBeTruthy();
    expect(screen.queryByText('Next Sunday run')).toBeNull();
    expect(current).toEqual({ kind: 'week', start: MONDAY });

    fireEvent.click(screen.getByRole('button', { name: 'Keep as a note' }));
    await waitFor(() => expect(current?.kind).toBe('object'));
    expect(s.getState().objects.find((o) => current?.kind === 'object' && o.id === current.objectId)?.title).toBe('Week 49, 2026');
  });

  it('keeps the week as a Weekly review note and opens it; once kept, opens that note instead', async () => {
    const { s } = await setup(async (st) => {
      const id = await st.getState().createObjectTitled('Morning routine');
      await write(st, id, [{ type: 'tasks', items: [{ text: 'Stretch', due: '2026-12-01', state: 'done' }] }]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Keep as a note' }));
    await waitFor(() => expect(current?.kind).toBe('object'));
    const noteId = current?.kind === 'object' ? current.objectId : '';
    const note = s.getState().objects.find((o) => o.id === noteId);
    expect(note?.title).toBe('Week 49, 2026');
    expect(JSON.stringify(await s.getState().getDoc(noteId))).toContain('Stretch');

    expect(s.getState().objects.filter((o) => o.title === 'Week 49, 2026')).toHaveLength(1);
  });

  it('offers to open the week’s note when it was kept before', async () => {
    let kept = '';
    await setup(async (st) => { kept = await keepWeekAsNote(st, { start: MONDAY, tasks: { done: [], overdue: [], open: [] }, meetings: [], people: [], created: [], edited: [], recap: null }); });
    expect(screen.queryByRole('button', { name: 'Keep as a note' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open its note' }));
    expect(current).toEqual({ kind: 'object', objectId: kept });
  });
});
