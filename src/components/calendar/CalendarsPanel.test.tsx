import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createCalendarRepo } from '../../lib/db/CalendarRepo';
import { ics, vevent } from '../../lib/calendar/fixtures';
import type { CalendarClient, CalendarView } from '../../lib/calendar/client';
import { createCalendarStore } from '../../stores/useCalendarStore';
import { CalendarProvider } from '../../stores/CalendarContext';
import { CalendarsSettings } from './CalendarsPanel';

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const TEXTS: Record<string, string> = {
  'https://w.example/private/a.ics': ics([vevent('UID:a', 'SUMMARY:A', 'DTSTART:20261019T090000Z', 'DTEND:20261019T100000Z'), vevent('UID:b', 'SUMMARY:B', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z')]),
};

async function setup(existing: CalendarView[] = []) {
  const db = createTestClient();
  await runMigrations(db);
  const repo = createCalendarRepo(db);
  const cals = [...existing];
  const client: CalendarClient = {
    list: vi.fn(async () => [...cals]),
    probe: vi.fn(async (url: string) => {
      if (url in TEXTS) return TEXTS[url];
      throw 'The link returned 404 — copy the secret address again';
    }),
    add: vi.fn(async (url: string, name: string, color: string, address: string | null) => {
      const view = { id: `new${cals.length}`, name, color, host: new URL(url).host, address };
      cals.push(view);
      return view;
    }),
    update: vi.fn(async (id: string, patch) => ({ ...cals.find((c) => c.id === id)!, name: patch.name, color: patch.color, address: patch.address })),
    remove: vi.fn(async () => {}),
    fetch: vi.fn(async () => TEXTS['https://w.example/private/a.ics']),
  };
  const store = createCalendarStore(repo, client, { now: () => new Date('2026-10-19T08:00:00.000Z') });
  return { repo, client, store };
}

function show(store: Awaited<ReturnType<typeof setup>>['store']) {
  const view = render(<CalendarProvider store={store}><CalendarsSettings /></CalendarProvider>);
  return { view };
}

const WORK: CalendarView = { id: 'w', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null };
const HOME: CalendarView = { id: 'h', name: 'Personal', color: 'green', host: 'p01-calendars.icloud.com', address: null };

describe('CalendarsSettings', () => {
  it('lists each calendar with its colour, name and how its last update went', async () => {
    const { repo, store } = await setup([WORK, HOME]);
    await repo.replace('w', [], minutesAgo(3));
    await repo.replace('h', [], minutesAgo(120));
    await repo.recordFailure('h', 'No connection', minutesAgo(1));
    await store.getState().load();
    show(store);
    const work = screen.getByText('Work').closest('li')!;
    expect(within(work).getByText('Updated 3 min ago')).toBeInTheDocument();
    expect(within(work).getByText('calendar.google.com')).toBeInTheDocument();
    expect(within(screen.getByText('Personal').closest('li')!).getByText("Couldn't update: No connection · last good 2 h ago")).toBeInTheDocument();
  });

  it('adds a calendar: check the link, see its name and events, pick name and colour, save — never showing the link again', async () => {
    const { client, store } = await setup();
    await store.getState().load();
    const { view } = show(store);
    fireEvent.click(screen.getByRole('button', { name: 'Add calendar' }));
    fireEvent.change(screen.getByLabelText('Calendar link'), { target: { value: 'https://w.example/private/a.ics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Found 2 events')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('me@example.com');
    expect(screen.getByLabelText('Your address on this calendar')).toHaveValue('me@example.com');
    expect(screen.getByRole('button', { name: 'blue' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(client.add).toHaveBeenCalledWith('https://w.example/private/a.ics', 'Work', 'blue', 'me@example.com'));
    expect(await screen.findByText('Work')).toBeInTheDocument();
    expect(view.container.textContent).not.toContain('/private/a.ics');
  });

  it('a link that does not work says why and saves nothing', async () => {
    const { client, store } = await setup();
    show(store);
    fireEvent.click(screen.getByRole('button', { name: 'Add calendar' }));
    fireEvent.change(screen.getByLabelText('Calendar link'), { target: { value: 'https://gone.example/x.ics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The link returned 404 — copy the secret address again');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(client.add).not.toHaveBeenCalled();
  });

  it('Change link gives a calendar a new link, keeping its name and colour', async () => {
    const { client, store } = await setup([WORK]);
    await store.getState().load();
    show(store);
    fireEvent.click(within(screen.getByText('Work').closest('li')!).getByRole('button', { name: 'Change link' }));
    fireEvent.change(screen.getByLabelText('New link for Work'), { target: { value: 'https://w.example/private/a.ics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    await waitFor(() => expect(client.update).toHaveBeenCalledWith('w', { name: 'Work', color: 'blue', address: null, url: 'https://w.example/private/a.ics' }));
  });

  it('Remove takes a calendar away at once; ↻ refreshes every calendar', async () => {
    const { client, store } = await setup([WORK, HOME]);
    await store.getState().load();
    show(store);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh calendars' }));
    await waitFor(() => expect(client.fetch).toHaveBeenCalledTimes(2));
    fireEvent.click(within(screen.getByText('Personal').closest('li')!).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByText('Personal')).toBeNull());
    expect(client.remove).toHaveBeenCalledWith('h');
  });

  it('explains where each provider keeps its link', async () => {
    const { store } = await setup();
    show(store);
    fireEvent.click(screen.getByRole('button', { name: 'Add calendar' }));
    expect(screen.getByText(/Settings → your calendar → Integrate calendar → Secret address in iCal format/)).toBeInTheDocument();
    expect(screen.getByText(/Share calendar → Public calendar → copy link/)).toBeInTheDocument();
    expect(screen.getByText(/Settings → Calendar → Shared calendars → Publish → ICS/)).toBeInTheDocument();
  });

  it('with no calendars, says so and offers Add calendar; Cancel brings the empty state back', async () => {
    const { store } = await setup();
    show(store);
    const empty = screen.getByText('No calendars yet').closest('li')!;
    fireEvent.click(within(empty).getByRole('button', { name: 'Add calendar' }));
    expect(screen.queryByText('No calendars yet')).toBeNull();
    expect(screen.getByLabelText('Calendar link')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('No calendars yet')).toBeInTheDocument();
  });
});
