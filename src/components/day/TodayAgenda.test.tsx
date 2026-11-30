import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { Occurrence } from '../../lib/calendar/types';
import type { MeetingRow } from '../../lib/calendar/today';
import { TodayAgenda } from './TodayAgenda';

const occ = (key: string, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'work', start: new Date(2026, 9, 19, 11).toISOString(), end: new Date(2026, 9, 19, 12).toISOString(), allDay: false,
  title: key, location: null, description: null, attendees: [], videoUrl: null, ...extra,
});
const meeting = (o: Occurrence, extra: Partial<MeetingRow> = {}): MeetingRow => ({
  occ: o, color: 'blue', time: '11:00–12:00', people: null, past: false, now: false, next: false, ...extra,
});

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const dune = await repos.objects.create({ typeId: pageTypeId, title: 'Dune' });
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, dune };
}

describe('TodayAgenda', () => {
  it('renders null when the day has no dated objects', async () => {
    const { s } = await setup();
    const { container } = render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[]} onSelect={() => {}} />
      </WorkspaceProvider>,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders each dated object as an All-day row with title and type name', async () => {
    const { s, dune } = await setup();
    render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[dune]} onSelect={() => {}} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('All-day')).toBeInTheDocument();
    expect(screen.getByText('Dune')).toBeInTheDocument();
    expect(screen.getByText('Page')).toBeInTheDocument();
  });

  it('clicking an event selects its object', async () => {
    const { s, dune } = await setup();
    const onSelect = vi.fn();
    render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[dune]} onSelect={onSelect} />
      </WorkspaceProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Dune/ }));
    expect(onSelect).toHaveBeenCalledWith(dune.id);
  });

  it("lists the day's meetings with their start and length; past ones fade, the next is marked, the now-line shows on today", async () => {
    const { s } = await setup();
    const past = occ('Standup', { start: new Date(2026, 9, 19, 9, 30).toISOString(), end: new Date(2026, 9, 19, 9, 45).toISOString() });
    const { container } = render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[]} onSelect={() => {}} now={new Date(2026, 9, 19, 10, 40)} calendar={{ allDay: [], meetings: [
          meeting(past, { time: '09:30–09:45', past: true }), meeting(occ('Orion sync'), { next: true, people: 'Tom, Sam' }),
        ] }} />
      </WorkspaceProvider>,
    );
    expect([...container.querySelectorAll('.app-ag__time')].map((e) => e.textContent)).toEqual(['09:30', '10:40', '11:00']);
    expect(screen.getByText('Standup').closest('.app-ag')).toHaveClass('is-past');
    const sync = screen.getByText('Orion sync').closest('.app-ag')!;
    expect(sync.textContent).toContain('Next');
    expect(sync.textContent).toContain('1h');
    expect(sync.textContent).toContain('Tom, Sam');
    expect(container.querySelector('.app-ag--now')).not.toBeNull();
  });

  it("says when a calendar couldn't update, so old meetings are not taken as current", async () => {
    const { s } = await setup();
    render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[]} onSelect={() => {}} stale="Work calendar couldn't update · showing 2 h ago" calendar={{ allDay: [], meetings: [meeting(occ('Orion sync'))] }} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText("Work calendar couldn't update · showing 2 h ago")).toBeInTheDocument();
  });

  it('no now-line or Next on another day', async () => {
    const { s } = await setup();
    const { container } = render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[]} onSelect={() => {}} calendar={{ allDay: [], meetings: [meeting(occ('Orion sync'))] }} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText('Orion sync')).toBeInTheDocument();
    expect(container.querySelector('.app-ag--now')).toBeNull();
    expect(screen.queryByText('Next')).toBeNull();
  });

  it('Join opens the call and Notes the meeting note', async () => {
    const { s } = await setup();
    const openExternal = vi.fn();
    const onNotes = vi.fn();
    const withNote = occ('Review');
    render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[]} onSelect={() => {}} openExternal={openExternal} onNotes={onNotes} noteOf={(o) => (o === withNote ? 'n1' : null)}
          calendar={{ allDay: [], meetings: [meeting(occ('Orion sync', { videoUrl: 'https://meet.google.com/x' })), meeting(withNote)] }} />
      </WorkspaceProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(openExternal).toHaveBeenCalledWith('https://meet.google.com/x');
    fireEvent.click(screen.getAllByRole('button', { name: 'Notes' })[0]);
    expect(onNotes).toHaveBeenCalledWith(expect.objectContaining({ key: 'Orion sync' }));
    expect(screen.getByRole('button', { name: 'Open notes' })).toBeInTheDocument();
  });

  it('all-day events sit with the dated notes', async () => {
    const { s } = await setup();
    render(
      <WorkspaceProvider store={s}>
        <TodayAgenda onDay={[]} onSelect={() => {}} calendar={{ allDay: [{ occ: occ('Trip', { allDay: true }), color: 'green' }], meetings: [] }} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText('Trip')).toBeInTheDocument();
    expect(screen.getByText('All-day')).toBeInTheDocument();
  });
});
