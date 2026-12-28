import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceState } from '../../stores/useWorkspaceStore';
import { useToasts } from '../toast/toastStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { todayIso, addDays } from '../../lib/date/day';
import { wikilinkNodeJSON } from '../../lib/editor/wikilink';
import { createCalendarStore } from '../../stores/useCalendarStore';
import { CalendarProvider } from '../../stores/CalendarContext';
import { DayView } from './DayView';
import { createListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import { openExternal } from '../../lib/openExternal';
import { seedPrep } from '../../lib/calendar/prepFixtures';

vi.mock('../../lib/openExternal', () => ({ openExternal: vi.fn() }));
import type { ProseMirrorJSON } from '../../types/domain';

// ── doc helpers ───────────────────────────────────────────────────────────────

function todoDoc(text: string, dueDate?: string): ProseMirrorJSON {
  const paragraphContent: ProseMirrorJSON['content'] = dueDate
    ? [
        { type: 'text', text },
        { type: 'dueDate', attrs: { date: dueDate } },
      ]
    : [{ type: 'text', text }];

  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { id: `tid-${text.replace(/\s+/g, '-')}`, checked: false },
            content: [{ type: 'paragraph', content: paragraphContent }],
          },
        ],
      },
    ],
  };
}

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const bookType = await store.getState().createType({ name: 'Book' });
  await store.getState().updateType(bookType, { properties: [{ id: 'due', name: 'Due', kind: 'date' }] });
  await store.getState().loadObjectTypes();
  const bookId = await store.getState().createDatedObject(bookType, todayIso()); // a Book due today
  await store.getState().renameObject(bookId, 'Dune');
  await store.getState().loadObjects();
  return { store, bookType, bookId, repos };
}

describe('DayView', () => {
  it('a Meeting note next to an all-day event of the same name stays listed (all-day events have no notes)', async () => {
    const { store, repos } = await setup();
    const meetingType = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(meetingType, { properties: [{ id: 'mdate', name: 'Date', kind: 'date' }] });
    const note = await store.getState().createObjectTitled('Offsite', meetingType);
    await store.getState().setPropertyValue(note, 'mdate', todayIso());
    await repos.calendar.replace('work', [{ key: 'o1', calendarId: 'work', start: todayIso(), end: addDays(todayIso(), 1), allDay: true, title: 'Offsite', location: null, description: null, attendees: [], videoUrl: null }], new Date().toISOString());
    const calendar = createCalendarStore(repos.calendar, {
      list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
      probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
    }, { now: () => new Date() });
    await calendar.getState().load();
    render(<CalendarProvider store={calendar}><NavProvider><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider></CalendarProvider>);
    const rail = await screen.findByRole('complementary', { name: 'Day at a glance' });
    await within(rail).findAllByText('Offsite');
    expect(within(rail).getByRole('button', { name: /Offsite/ })).toBeInTheDocument();
  });

  it("the rail shows the day's meetings, and a meeting's note is not listed again", async () => {
    const { store, repos } = await setup();
    const meetingType = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(meetingType, { properties: [{ id: 'mdate', name: 'Date', kind: 'date' }] });
    const note = await store.getState().createObjectTitled('Standup', meetingType);
    await store.getState().setPropertyValue(note, 'mdate', todayIso());
    const at = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString(); };
    await repos.calendar.replace('work', [{ key: 's1', calendarId: 'work', start: at(9), end: at(10), allDay: false, title: 'Standup', location: null, description: null, attendees: [], videoUrl: null }], new Date().toISOString());
    const calendar = createCalendarStore(repos.calendar, {
      list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
      probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
    }, { now: () => new Date() });
    await calendar.getState().load();
    render(<CalendarProvider store={calendar}><NavProvider><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider></CalendarProvider>);
    const rail = await screen.findByRole('complementary', { name: 'Day at a glance' });
    expect(await within(rail).findByText('Standup')).toBeInTheDocument();
    expect(within(rail).getAllByText('Standup')).toHaveLength(1);
    expect(within(rail).getByRole('button', { name: 'Open notes' })).toBeInTheDocument();
    expect(within(rail).getByText('Dune')).toBeInTheDocument();
  });

  it('a meeting with someone known has Prep from their earlier meetings; one with no one known stays quiet', async () => {
    const { store, repos } = await setup();
    const seeded = await seedPrep(store);
    const day = addDays(todayIso(), 1);
    const at = (h: number) => { const d = new Date(`${day}T00:00:00`); d.setHours(h); return d.toISOString(); };
    const event = (key: string, h: number, email: string) => ({ key, calendarId: 'work', start: at(h), end: at(h + 1), allDay: false, title: key, location: null, description: null, attendees: [{ name: 'Someone', email }], videoUrl: null });
    await repos.calendar.replace('work', [event('Planning', 10, 'ada@example.com'), event('Intro call', 14, 'new@example.com')], new Date().toISOString());
    const calendar = createCalendarStore(repos.calendar, {
      list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
      probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
    }, { now: () => new Date() });
    await calendar.getState().load();
    render(<CalendarProvider store={calendar}><NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: day }} /></WorkspaceProvider></NavProvider></CalendarProvider>);
    const rail = await screen.findByRole('complementary', { name: 'Day at a glance' });
    const prep = await within(rail).findByRole('button', { name: 'Prep' });
    expect(within(rail).getAllByRole('button', { name: 'Prep' })).toHaveLength(1);
    expect(prep.closest('.app-ag')!.textContent).toContain('Planning');
    fireEvent.click(prep);
    expect(within(rail).getByText('Ship on Friday. Ada writes the release notes.')).toBeInTheDocument();
    fireEvent.click(within(rail).getByRole('button', { name: /Roadmap/ }));
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: seeded.roadmap }));
  });

  it("the rail's now-line, past and Next follow the clock while the note stays open", async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 9, 19, 10, 40));
    try {
      const { store, repos } = await setup();
      const at = (h: number) => new Date(2026, 9, 19, h).toISOString();
      await repos.calendar.replace('work', [{ key: 'r1', calendarId: 'work', start: at(11), end: at(12), allDay: false, title: 'Orion sync', location: null, description: null, attendees: [], videoUrl: null }], new Date().toISOString());
      const calendar = createCalendarStore(repos.calendar, {
        list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
        probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
      }, { now: () => new Date() });
      await calendar.getState().load();
      render(<CalendarProvider store={calendar}><NavProvider><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider></CalendarProvider>);
      const rail = await screen.findByRole('complementary', { name: 'Day at a glance' });
      expect(await within(rail).findByText('10:40')).toBeInTheDocument();
      expect(within(rail).getByText('Next')).toBeInTheDocument();
      act(() => { vi.setSystemTime(new Date(2026, 9, 19, 12, 4)); vi.advanceTimersByTime(60_000); });
      expect(within(rail).getByText('12:05')).toBeInTheDocument();
      expect(within(rail).getByText('Orion sync').closest('.app-ag')).toHaveClass('is-past');
      expect(within(rail).queryByText('Next')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Join opens the call, opens the meeting note and starts recording into it', async () => {
    const { store, repos } = await setup();
    const at = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString(); };
    await repos.calendar.replace('work', [{ key: 'j1', calendarId: 'work', start: at(9), end: at(10), allDay: false, title: 'Harbor Sync', location: null, description: null, attendees: [], videoUrl: 'https://meet.google.com/abc-defg-hij' }], new Date().toISOString());
    const calendar = createCalendarStore(repos.calendar, {
      list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
      probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
    }, { now: () => new Date() });
    await calendar.getState().load();
    const start = vi.fn(async () => {});
    const listen = createListenStore({ check: async () => ({ supported: true, model: { state: 'ready' as const }, summaryModel: { state: 'ready' as const }, permissions: { mic: 'granted' as const, call: 'askable' as const } }), checkAudio: async () => {}, onCheck: async () => () => {}, start, stop: async () => {}, status: async () => ({ running: false }), audio: async () => '', onEvent: async () => () => {}, retryModel: async () => {}, resetMic: async () => {}, summaryPart: async () => ({ notes: '', moments: [] }), summaryWhole: async () => ({ summary: '', key_moments: [] }) },
      { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(), storage: null });
    await listen.getState().init();
    render(<CalendarProvider store={calendar}><ListenProvider store={listen}><NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider></ListenProvider></CalendarProvider>);
    const rail = await screen.findByRole('complementary', { name: 'Day at a glance' });
    fireEvent.click(await within(rail).findByRole('button', { name: 'Join' }));
    await waitFor(() => expect(start).toHaveBeenCalledWith());
    expect(openExternal).toHaveBeenCalledWith('https://meet.google.com/abc-defg-hij');
    const note = store.getState().objects.find((o) => o.title === 'Harbor Sync')!;
    expect(listen.getState().noteId).toBe(note.id);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: note.id }));
  });

  it('renders the day header and the daily note section', async () => {
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider>);
    expect(document.querySelector('.app-crumb-cur')?.textContent).toBe('Daily note');
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Daily note' })).toBeInTheDocument();
  });

  it('opening a day creates nothing, yet shows an editable note (the template for today)', async () => {
    const { store } = await setup();
    const dailyTypeId = store.getState().dailyNoteTypeId!;
    const count = () => store.getState().objects.filter((o) => o.typeId === dailyTypeId).length;
    const before = count();
    // A future non-Monday (Mondays use the Weekly review template).
    const future = [5, 6].map((n) => addDays(todayIso(), n)).find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 1)!;
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: future }} /></WorkspaceProvider></NavProvider>);
    await screen.findByTestId('doc-editor');
    expect(await screen.findByText('Focus')).toBeTruthy(); // future day → Workday template draft
    expect(count()).toBe(before);
  });

  it("browsing from a written day never copies its note into the next days", async () => {
    const { store } = await setup();
    await store.getState().saveDaily(todayIso(), todoDoc('Only today'));
    const tree = (date: string) => (
      <NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date }} /></WorkspaceProvider></NavProvider>
    );
    const { rerender, unmount } = render(tree(todayIso()));
    await screen.findByText('Only today');
    rerender(tree(addDays(todayIso(), 1)));
    await screen.findByText('Notes'); // in both Workday and Weekly review
    rerender(tree(addDays(todayIso(), 2))); // unmount-flushes the day-1 editor
    await screen.findByText('Notes');
    unmount();
    await new Promise((r) => setTimeout(r, 50));
    const titles = store.getState().objects.filter((o) => o.typeId === store.getState().dailyNoteTypeId).map((o) => o.title);
    expect(titles).not.toContain(addDays(todayIso(), 1));
    expect(titles).not.toContain(addDays(todayIso(), 2));
  });

  it('saveDaily: first real write creates the note, going back to blank deletes it', async () => {
    const { store } = await setup();
    const day = addDays(todayIso(), -3);
    const find = () => store.getState().objects.find((o) => o.typeId === store.getState().dailyNoteTypeId && o.title === day);
    await store.getState().saveDaily(day, { type: 'doc', content: [{ type: 'paragraph' }] });
    expect(find()).toBeUndefined(); // blank write → still nothing
    await store.getState().saveDaily(day, todoDoc('Call venue'));
    expect(find()).toBeDefined();
    await store.getState().saveDaily(day, { type: 'doc', content: [{ type: 'paragraph' }] });
    expect(find()).toBeUndefined();
  });

  it('lists a dated object in the Today agenda rail and opens it on click', async () => {
    captured = null;
    const { store, bookId } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider>);
    const rail = await screen.findByRole('complementary', { name: 'Day at a glance' });
    const item = within(rail).getByRole('button', { name: /Dune/ });
    fireEvent.click(item);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: bookId }));
  });

  it('shows a citing page under "Referenced in this note" and opens it from the quote', async () => {
    captured = null;
    const { store } = await setup();
    // Ensure today's daily exists, then cite it from another page (wikilink + links row).
    await store.getState().ensureDaily(todayIso());
    const daily = store.getState().objects.find((o) => o.title === todayIso())!;
    const pageId = await store.getState().createObjectTitled('Release retrospective');
    await store.getState().saveDoc(pageId, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Wrap-up notes for ' }, wikilinkNodeJSON(daily.id, todayIso())] },
      ],
    });
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider>);
    const refs = await screen.findByRole('region', { name: 'Referenced in this note' });
    expect(within(refs).getByText('Release retrospective')).toBeInTheDocument();
    fireEvent.click(within(refs).getByRole('button', { name: /Wrap-up notes/ }));
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: pageId }));
  });

  it('has no "Add to this day" section (removed by the redesign)', async () => {
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider>);
    await screen.findByRole('region', { name: 'Daily note' });
    expect(screen.queryByText('Add to this day')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Book' })).toBeNull();
  });

  it('steps days and jumps back to today', async () => {
    captured = null;
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByLabelText('Previous day'));
    await waitFor(() => {
      expect(captured?.kind).toBe('day');
      if (captured?.kind === 'day') expect(captured.date).toBe(addDays(todayIso(), -1));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => {
      if (captured?.kind === 'day') expect(captured.date).toBe(todayIso());
    });
  });

  describe('the to-dos of other notes at the top of today’s note', () => {
    const at = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

    async function mountToday(events: object[] = [], more: (st: () => WorkspaceState, ids: { page: string; daily: string }) => Promise<void> = async () => {}) {
      localStorage.clear();
      useToasts.setState({ toasts: [] });
      const db = createTestClient();
      await runMigrations(db);
      const repos = createRepos(db);
      const all = await repos.objectTypes.findAll();
      const [page, daily] = ['Page', 'Daily Note'].map((n) => all.find((t) => t.name === n)!.id);
      const store = createWorkspaceStore(repos, page);
      const left = await repos.objects.create({ typeId: daily, title: addDays(todayIso(), -1) });
      await repos.objectDocs.save(left.id, todoDoc('left open yesterday'));
      const old = await repos.objects.create({ typeId: daily, title: addDays(todayIso(), -40) });
      await repos.objectDocs.save(old.id, todoDoc('ask Ada for the icons'));
      const plan = await repos.objects.create({ typeId: page, title: 'Launch plan' });
      await repos.objectDocs.save(plan.id, todoDoc('send the report', todayIso()));
      await store.getState().loadObjectTypes();
      await more(store.getState, { page, daily });
      await store.getState().loadObjects();
      await store.getState().loadTasks();
      await repos.calendar.replace('work', events as never, new Date().toISOString());
      const calendar = createCalendarStore(repos.calendar, {
        list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
        probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
      }, { now: () => new Date() });
      await calendar.getState().load();
      const view = <CalendarProvider store={calendar}><NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: todayIso() }} /></WorkspaceProvider></NavProvider></CalendarProvider>;
      return { store, view, ...render(view) };
    }
    const folded = () => screen.findByRole('region', { name: 'Overdue' });
    /** Overdue, opened: it starts as one line. */
    const late = async () => {
      const region = await folded();
      const fold = within(region).queryByRole('button', { name: /^Overdue/, expanded: false });
      if (fold) fireEvent.click(fold);
      return region;
    };
    const textsIn = (region: HTMLElement | null) => [...(region?.querySelectorAll('.also-row__text') ?? [])].map((e) => e.textContent);
    const texts = async () => textsIn(await late());

    it('has what is planned for today, then what is overdue, each with how late it is', async () => {
      await mountToday();
      await waitFor(async () => expect(await texts()).toEqual(['left open yesterday', 'ask Ada for the icons']));
      const planned = screen.getByRole('region', { name: 'Planned for today' });
      expect(textsIn(planned)).toEqual(['send the report']);
      expect(planned).toHaveTextContent('Launch plan');
      expect((await late()).querySelector('h2')).toHaveTextContent(/^Overdue 2$/); // both are here: nothing more to see
      expect([...(await late()).querySelectorAll('.late')].map((e) => e.textContent)).toEqual(['1 day late', '5 weeks late']);
      expect(within(screen.getByRole('complementary', { name: 'Day at a glance' })).queryByText('send the report')).toBeNull();
    });

    it('keeps overdue to one line until it is opened, and open from then on', async () => {
      const { view, unmount } = await mountToday();
      const fold = await within(await folded()).findByRole('button', { name: 'Overdue 2', expanded: false });
      expect(within(await folded()).queryAllByRole('checkbox')).toEqual([]);
      fireEvent.click(fold);
      expect(fold).toHaveAttribute('aria-expanded', 'true');
      expect(within(await folded()).getAllByRole('checkbox')).toHaveLength(2);
      unmount();
      render(view);
      await waitFor(async () => expect(within(await folded()).getAllByRole('checkbox')).toHaveLength(2));
    });

    it('leaves the total and See all once the day’s few are dealt with', async () => {
      const { store } = await mountToday([], async (st, { daily }) => {
        for (const ago of [2, 3]) await st().saveDoc(await st().createObject(daily, addDays(todayIso(), -ago)), todoDoc(`left ${ago} days ago`));
      });
      await waitFor(async () => expect(await texts()).toHaveLength(3));
      for (let n = 3; n > 0; n--) {
        fireEvent.click(within(await folded()).getAllByRole('button', { name: 'Not today' })[0]);
        await waitFor(async () => expect(within(await folded()).queryAllByRole('button', { name: 'Not today' }).length).toBe(n - 1));
      }
      expect(store.getState().tasks.filter((t) => t.state === 'open' && t.date! < todayIso())).toHaveLength(4);
      expect(within(await folded()).queryByRole('button', { name: /^Overdue/ })).toBeNull();
      fireEvent.click(within(await folded()).getByRole('button', { name: 'See all' }));
      expect(captured).toEqual({ kind: 'tasks' });
    });

    it('says who an overdue one is about, and does not list it again under a meeting with them', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(new Date().setHours(8, 0, 0, 0)) });
      try {
        await mountToday(
          [{ key: 'sync', calendarId: 'work', start: at(10), end: at(11), allDay: false, title: 'Design sync', location: null, description: null, attendees: [{ name: 'Ada Lovelace', email: null }], videoUrl: null }],
          async (st) => {
            const person = await st().createType({ name: 'Person' });
            await st().loadObjectTypes();
            await st().createObjectTitled('Ada Lovelace', person);
          },
        );
        await waitFor(async () => expect(await texts()).toEqual(['left open yesterday', 'ask Ada for the icons']));
        expect(await late()).toHaveTextContent('ask Ada for the iconsAda Lovelace');
        expect(within(screen.getByRole('complementary', { name: 'Day at a glance' })).queryByText('ask Ada for the icons')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('sends one away for the day, and keeps it away when the note is opened again', async () => {
      const { view, unmount } = await mountToday();
      fireEvent.click(within((await within(await late()).findByText('left open yesterday')).closest('li')!).getByRole('button', { name: 'Not today' }));
      await waitFor(async () => expect(await texts()).toEqual(['ask Ada for the icons']));
      unmount();
      render(view);
      await waitFor(async () => expect(await texts()).toEqual(['ask Ada for the icons']));
    });

    it('keeps the morning’s choice: one done brings no other in, and the count and See all lead to the rest', async () => {
      const { store, view, unmount } = await mountToday([], async (st, { daily }) => {
        for (const ago of [2, 3]) await st().saveDoc(await st().createObject(daily, addDays(todayIso(), -ago)), todoDoc(`left ${ago} days ago`));
      });
      await waitFor(async () => expect(await texts()).toEqual(['left open yesterday', 'left 2 days ago', 'left 3 days ago']));
      expect((await late()).querySelector('h2')).toHaveTextContent(/^Overdue 4$/);
      await act(() => store.getState().setTaskState(store.getState().tasks.find((t) => t.text === 'left open yesterday')!.taskId, 'done'));
      unmount();
      render(view);
      await waitFor(async () => expect(await texts()).toEqual(['left 2 days ago', 'left 3 days ago']));
      fireEvent.click(within(await late()).getByRole('button', { name: 'See all' }));
      expect(captured).toEqual({ kind: 'tasks' });
    });

    it('holds the only one left in its place for a moment once ticked', async () => {
      const { store } = await mountToday([], async (st) => { await st().loadObjects(); await st().loadTasks(); await st().setTaskState(st().tasks.find((t) => t.text === 'ask Ada for the icons')!.taskId, 'done'); });
      await waitFor(async () => expect(await texts()).toEqual(['left open yesterday']));
      const box = () => within(screen.getByText('left open yesterday').closest('li')!).getByRole('checkbox');
      fireEvent.click(box()); // in progress
      await waitFor(() => expect(store.getState().tasks.find((t) => t.text === 'left open yesterday')!.state).toBe('doing'));
      fireEvent.click(box());
      await waitFor(() => expect(store.getState().tasks.find((t) => t.text === 'left open yesterday')!.state).toBe('done'));
      expect(await texts()).toEqual(['left open yesterday']);
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Overdue' })).toBeNull(), { timeout: 2000 });
    });

    it('chooses later in the day when there was nothing overdue at first', async () => {
      const { store } = await mountToday([], async (st) => { await st().loadObjects(); await st().loadTasks(); for (const t of st().tasks.filter((x) => x.date !== todayIso())) await st().setTaskState(t.taskId, 'done'); });
      await screen.findByText('send the report');
      expect(screen.queryByRole('region', { name: 'Overdue' })).toBeNull();
      await act(() => store.getState().setTaskState(store.getState().tasks.find((t) => t.text === 'left open yesterday')!.taskId, 'open'));
      expect(await texts()).toEqual(['left open yesterday']);
    });

    it('offers to make one planned for today an object, as Due does on other days', async () => {
      await mountToday();
      const asked: string[] = [];
      const listen = (e: Event) => asked.push((e as CustomEvent<{ taskId: string }>).detail.taskId);
      document.addEventListener('annoto:promote-todo', listen);
      fireEvent.click(within((await screen.findByText('send the report')).closest('li')!).getByRole('button', { name: 'Promote to task' }));
      document.removeEventListener('annoto:promote-todo', listen);
      expect(asked).toHaveLength(1);
    });

    it('moves one to today, in the note it was written in', async () => {
      const { store } = await mountToday();
      fireEvent.click(within((await within(await late()).findByText('left open yesterday')).closest('li')!).getByRole('button', { name: 'Do it today' }));
      await waitFor(() => expect(store.getState().tasks.find((t) => t.text === 'left open yesterday')).toMatchObject({ date: todayIso(), sourceTitle: addDays(todayIso(), -1) }));
      await waitFor(() => expect(textsIn(screen.getByRole('region', { name: 'Planned for today' }))).toContain('left open yesterday'));
      expect(await texts()).toEqual(['ask Ada for the icons']);
    });
  });

  it("a todo dated tomorrow in today's note shows on tomorrow's day, before it has a note", async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const store = createWorkspaceStore(repos, allTypes.find((t) => t.name === 'Page')!.id);
    const tomorrow = addDays(todayIso(), 1);
    const todayDaily = await repos.objects.create({ typeId: allTypes.find((t) => t.name === 'Daily Note')!.id, title: todayIso() });
    await repos.objectDocs.save(todayDaily.id, todoDoc('call the bank', tomorrow));
    await store.getState().loadObjects();
    await store.getState().loadObjectTypes();
    await store.getState().loadTasks();

    render(<NavProvider><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: tomorrow }} /></WorkspaceProvider></NavProvider>);

    const due = await screen.findByRole('region', { name: 'Due' });
    expect(within(due).getByText('call the bank')).toBeInTheDocument();
  });

  it("a plain line dated tomorrow shows on tomorrow's day too, and opens the note it was written in", async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const store = createWorkspaceStore(repos, allTypes.find((t) => t.name === 'Page')!.id);
    const tomorrow = addDays(todayIso(), 1);
    const page = await repos.objects.create({ typeId: allTypes.find((t) => t.name === 'Page')!.id, title: 'Release plan' });
    await repos.objectDocs.save(page.id, {
      type: 'doc',
      content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Vega+/Orion ' }, { type: 'dueDate', attrs: { date: tomorrow, label: 'Tomorrow' } }] }] }] }],
    });
    await store.getState().loadObjects();
    await store.getState().loadObjectTypes();
    await store.getState().loadTasks();

    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: tomorrow }} /></WorkspaceProvider></NavProvider>);

    const due = await screen.findByRole('region', { name: 'Due' });
    expect(within(due).getByText('Vega+/Orion')).toBeInTheDocument();
    fireEvent.click(within(due).getByRole('button', { name: 'Release plan' }));
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: page.id }));
  });

  it('its "Week N" opens that week\'s review, Monday to Sunday', async () => {
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><DayView target={{ kind: 'day', date: '2026-12-03' }} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Week 49' }));
    expect(captured).toEqual({ kind: 'week', start: '2026-11-30' });
  });
});
