import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { TaskItem } from '../../lib/tasks/types';
import type { ViewTarget } from '../../lib/nav/target';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';

const invoke = vi.fn(async (..._args: unknown[]) => undefined);
let onAction: ((e: { payload: unknown }) => void) | null = null;
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: unknown) => invoke(cmd, args), isTauri: () => true }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (_event: string, cb: (e: { payload: unknown }) => void) => {
    onAction = cb;
    return () => { onAction = null; };
  }),
}));

const { Reminders } = await import('./Reminders');
const prefs = await import('../../lib/reminders/prefs');
const reveal = await import('../../lib/editor/revealTodo');

const TODAY = '2026-12-05';
const todo = (over: Partial<TaskItem> = {}): TaskItem => ({
  taskId: 't1', objectId: 'o1', text: 'Call the dentist', state: 'open', date: TODAY, time: '09:00',
  kind: 'todo', sourceTitle: 'Errands', sourceTypeId: 'page', ...over,
});

let target: ViewTarget | null = null;
function Where() {
  target = useNav().currentTarget;
  return null;
}

async function mount(tasks: TaskItem[], asks: unknown[] = []) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  store.setState({ tasks });
  const feed = createFeedStore(repos.feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: () => TODAY, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  if (asks.length) await feed.getState().setItems('slack', asks, null);
  render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        <FeedProvider store={feed}>
          <Reminders />
          <Where />
        </FeedProvider>
      </WorkspaceProvider>
    </NavProvider>,
  );
  // The event listener registers on a promise: let it settle (waitFor would wait on the faked timers).
  await act(async () => {});
  expect(onAction).not.toBeNull();
  return store;
}

describe('Reminders', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(`${TODAY}T08:00:00`));
    localStorage.clear();
    prefs.setRemindersOn(true);
    invoke.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('first use: says what will happen; Allow sends a notification now and does not ask again', async () => {
    await mount([todo()]);
    expect(screen.getByRole('dialog', { name: "Get a reminder at a to-do's time" }).textContent).toContain('Call the dentist');
    fireEvent.click(screen.getByRole('button', { name: 'Allow notifications' }));
    expect(invoke).toHaveBeenCalledWith('reminders_notify', expect.objectContaining({ title: 'Reminders are on' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(prefs.remindersIntroduced()).toBe(true);
  });

  it('Turn off turns reminders off: nothing is sent at the time', async () => {
    await mount([todo()]);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(prefs.remindersOn()).toBe(false);
    act(() => { vi.advanceTimersByTime(2 * 60 * 60_000); });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('Not now, or Esc, puts the question off for a week; the reminder still comes', async () => {
    await mount([todo()]);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(prefs.remindersIntroduced()).toBe(false);
    act(() => { vi.advanceTimersByTime(2 * 60 * 60_000); });
    expect(invoke).toHaveBeenCalledWith('reminders_notify', expect.objectContaining({ body: expect.stringContaining('Errands') }));

    cleanup();
    vi.setSystemTime(new Date(2026, 11, 12, 8));
    await mount([todo({ date: '2026-12-12' })]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(prefs.remindersOn()).toBe(true);
  });

  it('an Esc meant for a menu, a dialog or a field leaves the card there', async () => {
    await mount([todo()]);
    const menu = document.body.appendChild(Object.assign(document.createElement('div'), { innerHTML: '<div role="menu"></div>' }));
    menu.firstElementChild!.addEventListener('keydown', () => menu.remove()); // closes on the key, as a menu does
    fireEvent.keyDown(menu.firstElementChild!, { key: 'Escape' });
    const field = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(field, { key: 'Escape' });
    field.remove();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('at the time, asks the desktop app for the notification, with the to-do for its click', async () => {
    prefs.markRemindersIntroduced();
    await mount([todo()]);
    act(() => { vi.advanceTimersByTime(60 * 60_000); });
    expect(invoke).toHaveBeenCalledWith('reminders_notify', expect.objectContaining({ title: 'Call the dentist', taskId: 't1', objectId: 'o1' }));
  });

  it('a click opens the note at the to-do; a summary opens Tasks; Snooze reminds again', async () => {
    prefs.markRemindersIntroduced();
    const spy = vi.spyOn(reveal, 'revealTodo');
    await mount([todo()]);
    act(() => onAction!({ payload: { action: 'tap', taskId: 't1', objectId: 'o1' } }));
    expect(target).toEqual({ kind: 'object', objectId: 'o1' });
    expect(spy).toHaveBeenCalledWith('o1', 't1');
    act(() => onAction!({ payload: { action: 'tap', taskId: null, objectId: null } }));
    expect(target).toEqual({ kind: 'tasks' });

    act(() => { vi.advanceTimersByTime(60 * 60_000); }); // 09:00, told
    invoke.mockClear();
    act(() => onAction!({ payload: { action: 'snooze-10', taskId: 't1', objectId: 'o1' } }));
    act(() => { vi.advanceTimersByTime(10 * 60_000); });
    expect(invoke).toHaveBeenCalledWith('reminders_notify', expect.objectContaining({ title: 'Call the dentist' }));
  });

  describe('the Home’s morning nudge', () => {
    const due = [{ kind: 'ask', external_id: 'a', who: 'Maya Chen', ask: 'Send the final headcount', due: TODAY }];

    it('at the set time, one notification says what is due; its click opens the Home', async () => {
      prefs.markRemindersIntroduced();
      prefs.setHomeNudgeAt('08:30');
      await mount([], due);
      act(() => { vi.advanceTimersByTime(30 * 60_000); });
      expect(invoke).toHaveBeenCalledWith('reminders_notify', expect.objectContaining({ title: '1 thing due today', body: 'Send the final headcount (Maya Chen)', taskId: 'home-nudge' }));
      act(() => onAction!({ payload: { action: 'tap', taskId: 'home-nudge', objectId: '' } }));
      expect(target).toEqual({ kind: 'home' });
    });

    it('first use, with the nudge next: the explanation says what the nudge is', async () => {
      await mount([], due);
      expect(screen.getByRole('dialog').textContent).toContain('about what needs you that day (“1 thing due today”)');
    });

    it('turned off in Settings › Home, it stays quiet', async () => {
      prefs.markRemindersIntroduced();
      prefs.setHomeNudgeOn(false);
      await mount([], due);
      act(() => { vi.advanceTimersByTime(2 * 60 * 60_000); });
      expect(invoke).not.toHaveBeenCalled();
    });
  });
});
