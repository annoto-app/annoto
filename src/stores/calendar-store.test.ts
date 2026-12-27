// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createCalendarRepo } from '../lib/db/CalendarRepo';
import { ics, vevent } from '../lib/calendar/fixtures';
import type { CalendarClient, CalendarView } from '../lib/calendar/client';
import { createCalendarStore } from './useCalendarStore';
import { parseCalendar } from '../lib/calendar/parse';
import type { CalendarRepo } from '../lib/db/CalendarRepo';
import { useCalendarSelector } from './CalendarContext';

const NOW = new Date('2026-10-19T06:00:00.000Z');
const DAY = '2026-10-19';
const meeting = (uid: string, title: string) => vevent(`UID:${uid}`, `SUMMARY:${title}`, 'DTSTART:20261019T090000Z', 'DTEND:20261019T100000Z');

/** A client whose calendars live in memory; `texts` is what each link serves. */
function fakeClient(texts: Record<string, string>) {
  const cals: { view: CalendarView; url: string }[] = [];
  const client: CalendarClient = {
    list: vi.fn(async () => cals.map((c) => c.view)),
    probe: vi.fn(async (url: string) => {
      if (!(url in texts)) throw 'The link returned 404 — copy the secret address again';
      return texts[url];
    }),
    add: vi.fn(async (url: string, name: string, color: string, address: string | null) => {
      const view = { id: `id${cals.length + 1}`, name, color, host: new URL(url).host, address };
      cals.push({ view, url });
      return view;
    }),
    update: vi.fn(async (id: string, patch: { name: string; color: string; address: string | null; url?: string }) => {
      const c = cals.find((x) => x.view.id === id)!;
      c.view = { ...c.view, name: patch.name, color: patch.color, address: patch.address };
      if (patch.url) c.url = patch.url;
      return c.view;
    }),
    remove: vi.fn(async (id: string) => {
      cals.splice(cals.findIndex((x) => x.view.id === id), 1);
    }),
    fetch: vi.fn(async (id: string) => texts[cals.find((x) => x.view.id === id)!.url]),
  };
  return client;
}

async function setup(texts: Record<string, string> = { 'https://w.example/a.ics': ics([meeting('m1', 'Standup')]) }) {
  const db = createTestClient();
  await runMigrations(db);
  const repo = createCalendarRepo(db);
  const client = fakeClient(texts);
  const store = createCalendarStore(repo, client, { now: () => NOW });
  await store.getState().load();
  return { store, client, repo, texts };
}

const titles = (store: Awaited<ReturnType<typeof setup>>['store']) => (store.getState().days[DAY] ?? []).map((o) => o.title);

describe('calendar store', () => {
  it('add saves the calendar, fetches it and caches its meetings; colours go blue, then green', async () => {
    const { store, client } = await setup({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup')]), 'https://p.example/b.ics': ics([meeting('m2', 'Gym')]) });
    await store.getState().loadDay(DAY);
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: store.getState().nextColor(), address: null });
    await store.getState().add({ url: 'https://p.example/b.ics', name: 'Personal', color: store.getState().nextColor(), address: null });
    expect(store.getState().calendars.map((c) => [c.name, c.color])).toEqual([['Work', 'blue'], ['Personal', 'green']]);
    expect(client.fetch).toHaveBeenCalledTimes(2);
    expect(titles(store).sort()).toEqual(['Gym', 'Standup']);
    expect(store.getState().statuses.id1).toMatchObject({ error: null, eventCount: 1 });
  });

  it('loads the days of a view with one query, each day with its own meetings, and reloads them after a refresh with one', async () => {
    const trip = vevent('UID:trip', 'SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261018', 'DTEND;VALUE=DATE:20261020');
    const { store, repo, texts } = await setup({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup'), trip]) });
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    const between = vi.spyOn(repo, 'between');
    const days = ['2026-10-17', '2026-10-18', DAY, '2026-10-20'];
    await store.getState().loadDays(days);
    expect(between.mock.calls).toEqual([['2026-10-17', '2026-10-20']]);
    expect(days.map((d) => store.getState().days[d].map((o) => o.title))).toEqual([[], ['Trip'], ['Trip', 'Standup'], []]);

    between.mockClear();
    texts['https://w.example/a.ics'] = ics([meeting('m1', 'Standup')]);
    await store.getState().refreshAll();
    expect(between).toHaveBeenCalledTimes(1);
    expect(days.map((d) => store.getState().days[d].map((o) => o.title))).toEqual([[], [], ['Standup'], []]);
  });

  it('a link that serves a web page keeps the last good meetings and says "Not a calendar file"', async () => {
    const { store, texts } = await setup();
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    texts['https://w.example/a.ics'] = '<html><body>Sign in</body></html>';
    await store.getState().refreshAll();
    await store.getState().loadDay(DAY);
    expect(titles(store)).toEqual(['Standup']);
    expect(store.getState().statuses.id1).toMatchObject({ error: 'Not a calendar file', eventCount: 1 });
  });

  it('probe reads a link without saving it, and turns failures into readable errors', async () => {
    const { store, client } = await setup({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup'), meeting('m2', 'Review')]), 'https://bad.example/x': '<html></html>' });
    expect(await store.getState().probe('https://w.example/a.ics')).toEqual({ name: 'me@example.com', address: 'me@example.com', count: 2 });
    await expect(store.getState().probe('https://bad.example/x')).rejects.toThrow('Not a calendar file');
    await expect(store.getState().probe('https://gone.example/x')).rejects.toThrow(/404/);
    expect(client.add).not.toHaveBeenCalled();
    expect(store.getState().calendars).toEqual([]);
  });

  it('update refreshes when the link or the address changes, not for a new name or colour', async () => {
    const { store, client, texts } = await setup();
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    vi.mocked(client.fetch).mockClear();
    await store.getState().update('id1', { name: 'Personal', color: 'teal', address: null });
    expect(client.fetch).not.toHaveBeenCalled();
    expect(store.getState().calendars[0]).toMatchObject({ name: 'Personal', color: 'teal' });
    texts['https://w.example/new.ics'] = ics([meeting('m9', 'Moved')]);
    await store.getState().update('id1', { name: 'Personal', color: 'teal', address: null, url: 'https://w.example/new.ics' });
    await store.getState().update('id1', { name: 'Personal', color: 'teal', address: 'me@example.com' });
    expect(client.fetch).toHaveBeenCalledTimes(2);
    await store.getState().loadDay(DAY);
    expect(titles(store)).toEqual(['Moved']);
  });

  it('remove drops its meetings and status at once', async () => {
    const { store, repo } = await setup();
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    await store.getState().loadDay(DAY);
    await store.getState().remove('id1');
    expect(titles(store)).toEqual([]);
    expect(store.getState().statuses).toEqual({});
    expect(await repo.onDay(DAY)).toEqual([]);
    expect(store.getState().calendars).toEqual([]);
  });

  it('a refresh updates the days already shown', async () => {
    const { store, texts } = await setup();
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    await store.getState().loadDay(DAY);
    texts['https://w.example/a.ics'] = ics([meeting('m1', 'Standup'), meeting('m3', 'Planning')]);
    await store.getState().refreshAll();
    expect(titles(store).sort()).toEqual(['Planning', 'Standup']);
  });

  it('keeps the meeting → note links, loaded from the cache and saved when a note is linked', async () => {
    const { store, repo } = await setup();
    await repo.linkNote('old', 'n0');
    await store.getState().load();
    await store.getState().linkNote('w1@x', 'n1');
    expect(store.getState().noteLinks).toEqual({ old: 'n0', 'w1@x': 'n1' });
    expect(await repo.noteLinks()).toEqual({ old: 'n0', 'w1@x': 'n1' });
  });

  it('a refresh that finishes after its calendar was removed writes nothing back', async () => {
    const { store, client, repo } = await setup();
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    let release!: (text: string) => void;
    vi.mocked(client.fetch).mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const running = store.getState().refreshAll();
    await store.getState().remove('id1');
    release(ics([meeting('m1', 'Standup')]));
    await running;
    expect(await repo.onDay(DAY)).toEqual([]);
    expect(await repo.statuses()).toEqual([]);
  });

  it('refreshAll skips a calendar removed while it runs; load clears what removed calendars left behind', async () => {
    const { store, client, repo } = await setup({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup')]), 'https://p.example/b.ics': ics([meeting('m2', 'Gym')]) });
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    await store.getState().add({ url: 'https://p.example/b.ics', name: 'Personal', color: 'green', address: null });
    vi.mocked(client.fetch).mockClear();
    let release!: (text: string) => void;
    vi.mocked(client.fetch).mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const running = store.getState().refreshAll();
    await store.getState().remove('id2');
    release(ics([meeting('m1', 'Standup')]));
    await running;
    expect(client.fetch).toHaveBeenCalledTimes(1);
    expect(Object.keys(store.getState().statuses)).toEqual(['id1']);

    await repo.replace('ghost', [{ key: 'g', calendarId: 'ghost', start: '2026-10-19T09:00:00.000Z', end: '2026-10-19T10:00:00.000Z', allDay: false, title: 'Ghost', location: null, description: null, attendees: [], videoUrl: null }], NOW.toISOString());
    await store.getState().load();
    expect((await repo.onDay(DAY)).map((o) => o.calendarId)).toEqual(['id1']);
    expect((await repo.statuses()).map((s) => s.calendarId)).toEqual(['id1']);
  });

  it('a day loaded while a refresh re-reads the cache stays loaded', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const real = createCalendarRepo(db);
    let open!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const atGate = new Promise<void>((r) => { reached = r; });
    // The refresh stops while re-reading the day already shown; another day loads meanwhile.
    const repo: CalendarRepo = { ...real, between: async (a, b) => { if (a === '2026-10-18') { reached(); await gate; } return real.between(a, b); } };
    const store = createCalendarStore(repo, fakeClient({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup')]) }), { now: () => NOW });
    store.setState({ days: { '2026-10-18': [] } });
    const refresh = store.getState().refresh('none');
    await atGate;
    await store.getState().loadDay(DAY);
    open();
    await refresh;
    expect(store.getState().days[DAY]).toBeDefined();
  });

  it('parses with the parser it is given (a worker in the app), for refresh and probe', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const parse = vi.fn(async (text: string, opts: Parameters<typeof parseCalendar>[1]) => parseCalendar(text, opts));
    const client = fakeClient({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup')]) });
    const store = createCalendarStore(createCalendarRepo(db), client, { now: () => NOW, parse });
    await store.getState().probe('https://w.example/a.ics');
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it('refreshIfStale fetches only when the last attempt is older than the limit', async () => {
    const db = createTestClient();
    await runMigrations(db);
    let now = NOW;
    const client = fakeClient({ 'https://w.example/a.ics': ics([meeting('m1', 'Standup')]) });
    const store = createCalendarStore(createCalendarRepo(db), client, { now: () => now });
    await store.getState().add({ url: 'https://w.example/a.ics', name: 'Work', color: 'blue', address: null });
    vi.mocked(client.fetch).mockClear();
    now = new Date(NOW.getTime() + 5 * 60_000);
    await store.getState().refreshIfStale(15 * 60_000);
    expect(client.fetch).not.toHaveBeenCalled();
    now = new Date(NOW.getTime() + 16 * 60_000);
    await store.getState().refreshIfStale(15 * 60_000);
    expect(client.fetch).toHaveBeenCalledTimes(1);
  });

  it('loads the attendee memory and keeps it in step with each answer', async () => {
    const { store, repo } = await setup();
    await repo.rememberPerson('old@x.org', 'p0');
    await store.getState().load();
    await store.getState().refuseProposal('z@x.org', null);
    await store.getState().leaveOut('n1', 'out@x.org');
    expect(store.getState().memory).toEqual({ is: { 'old@x.org': 'p0' }, refused: { 'z@x.org': [''] }, leftOut: { n1: ['out@x.org'] } });
  });

  it('outside a provider the hooks read an empty calendar list', () => {
    const { result } = renderHook(() => useCalendarSelector((s) => s.calendars));
    expect(result.current).toEqual([]);
  });
});
