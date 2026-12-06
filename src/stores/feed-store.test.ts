import { describe, it, expect, vi } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { createFeedStore } from './useFeedStore';
import { extractTodos } from '../lib/editor/doc';
import { noteTitled } from '../lib/feed/todo';
import { addDays, todayIso } from '../lib/date/day';
import { LOCAL_SOURCE, type FoundPromise } from '../lib/home/promises';
import type { FeedItem } from '../lib/feed/types';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const runRefresh = vi.fn(async () => {});
  const enableClaudeCode = vi.fn(async () => ({ refreshCommand: 'claude -p "go"', intervalMin: 20 }));
  const feed = createFeedStore(repos.feed, { captureBlock: ws.getState().captureBlock, loadTasks: ws.getState().loadTasks, today: todayIso, runRefresh, enableClaudeCode });
  await feed.getState().setItems('slack', [
    { external_id: 'a', title: 'Check the OEM build', url: 'https://slack.com/a', urgency: 'now' },
    { external_id: 'b', title: 'Send Thursday slides', urgency: 'today' },
  ], 'Claude Code');
  return { ws, feed, repos, runRefresh, enableClaudeCode };
}

async function todaysTodos(ws: Awaited<ReturnType<typeof setup>>['ws']) {
  const st = ws.getState();
  const daily = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())!;
  return extractTodos(await st.getDoc(daily.id));
}

describe('feed store', () => {
  it('→ Daily carries the history and links the notes that exist; the task keeps only its title', async () => {
    const { ws, repos } = await setup();
    const tom = await repos.objects.create({ typeId: ws.getState().pageTypeId, title: 'Tom' });
    await ws.getState().loadObjects();
    const linked = createFeedStore(repos.feed, {
      captureBlock: ws.getState().captureBlock, loadTasks: ws.getState().loadTasks, today: todayIso, runRefresh: async () => {},
      enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }),
      findNote: (name) => noteTitled(ws.getState().objects, ws.getState().dailyNoteTypeId, name),
    });
    await linked.getState().setItems('slack', [{ kind: 'ask', external_id: 'k', who: 'Tom', ask: 'Confirm the knob', where: '#orion', url: 'https://slack.com/k', excerpt: 'Is the logo the only blocker?' }], null);
    await linked.getState().toDaily(linked.getState().items[0].id);

    expect((await todaysTodos(ws)).some((t) => t.text === 'Confirm the knob')).toBe(true);
    const daily = ws.getState().objects.find((o) => o.typeId === ws.getState().dailyNoteTypeId && o.title === todayIso())!;
    const text = JSON.stringify(await ws.getState().getDoc(daily.id));
    expect(text).toContain('Is the logo the only blocker?');
    expect(text).toContain('https://slack.com/k');
    expect((await repos.links.findBacklinks(tom.id)).map((b) => b.sourceObjectTitle)).toEqual([todayIso()]);
  });

  it('setItems reports accepted/removed/rejected and reloads items sorted', async () => {
    const { feed } = await setup();
    expect(feed.getState().items.map((i) => i.externalId)).toEqual(['a', 'b']);
    expect(feed.getState().syncs).toEqual([expect.objectContaining({ source: 'slack', clientName: 'Claude Code' })]);
    const res = await feed.getState().setItems('slack', [{ external_id: 'b', title: 'Send slides' }, { title: 'no id' }], null);
    expect(res).toEqual({ accepted: 1, removed: 1, rejected: [{ index: 1, reason: expect.any(String) }] });
    expect(feed.getState().items.map((i) => i.title)).toEqual(['Send slides']);
  });

  it("toDaily appends the todo to today's daily note, marks the item converted with the taskItem id, and refreshes tasks", async () => {
    const { ws, feed, repos } = await setup();
    const item = feed.getState().items[0];
    await feed.getState().toDaily(item.id);
    // The daily template may seed its own todos; ours is the one with the item's text.
    const todo = (await todaysTodos(ws)).find((t) => t.text === 'Check the OEM build')!;
    expect(todo).toMatchObject({ date: null, state: 'open' });
    const stored = (await repos.feed.all()).find((i) => i.id === item.id)!;
    expect(stored).toMatchObject({ status: 'converted', convertedRef: todo.taskId });
    expect(feed.getState().items.map((i) => i.id)).not.toContain(item.id);
    expect(ws.getState().tasks.map((t) => t.taskId)).toContain(todo.taskId);
  });

  it('toTask writes a todo whose extracted date is the chosen day', async () => {
    const { ws, feed } = await setup();
    const tomorrow = addDays(todayIso(), 1);
    await feed.getState().toTask(feed.getState().items[1].id, tomorrow);
    const todo = (await todaysTodos(ws)).find((t) => t.text.startsWith('Send Thursday slides'));
    expect(todo?.date).toBe(tomorrow);
  });

  it('snooze hides the ask until tomorrow morning without a to-do; undoDone wakes it', async () => {
    const { ws, feed, repos } = await setup();
    const id = feed.getState().items[0].id;
    await feed.getState().snooze(id);
    const until = (await repos.feed.all()).find((i) => i.id === id)!.snoozedUntil!;
    expect(new Date(until).getDate()).toBe(new Date(Date.now() + 86_400_000).getDate());
    expect(new Date(until).getHours()).toBe(8);
    expect(feed.getState().lastDone).toEqual({ id, title: 'Check the OEM build', who: null, until });
    expect(await todaysTodos(ws).catch(() => [])).toEqual([]);

    await feed.getState().undoDone();
    expect((await repos.feed.all()).find((i) => i.id === id)).toMatchObject({ status: 'open', snoozedUntil: null });
    expect(feed.getState().lastDone).toBeNull();
  });

  it('dismiss remembers the item so undoDone puts it back open; clearDone forgets it', async () => {
    const { feed, repos } = await setup();
    const id = feed.getState().items[0].id;
    await feed.getState().dismiss(id);
    expect(feed.getState().lastDone).toEqual({ id, title: 'Check the OEM build', who: null });
    await feed.getState().undoDone();
    expect(feed.getState().items.map((i) => i.id)).toContain(id);
    expect((await repos.feed.all()).find((i) => i.id === id)).toMatchObject({ status: 'open', closedAt: null });
    expect(feed.getState().lastDone).toBeNull();

    await feed.getState().dismiss(id);
    feed.getState().clearDone();
    expect(feed.getState().lastDone).toBeNull();
  });

  it('dismiss removes the item from items and persists status dismissed', async () => {
    const { feed, repos } = await setup();
    const id = feed.getState().items[0].id;
    await feed.getState().dismiss(id);
    expect(feed.getState().items.map((i) => i.id)).not.toContain(id);
    expect((await repos.feed.all()).find((i) => i.id === id)!.status).toBe('dismissed');
  });

  it('starts idle and stores refresh status and config', async () => {
    const { feed } = await setup();
    expect(feed.getState().refresh).toEqual({ state: 'idle', at: null, error: null });
    feed.getState().setRefresh({ state: 'running', at: '2026-10-18T09:00:00.000Z', error: null });
    feed.getState().setRefreshConfig('claude -p "go"', 30);
    feed.getState().setClaudePath('/usr/local/bin/claude');
    expect(feed.getState()).toMatchObject({ refresh: { state: 'running' }, refreshCommand: 'claude -p "go"', intervalMin: 30, claudePath: '/usr/local/bin/claude' });
  });

  it('refreshNow runs the command and surfaces a launch failure as an error status', async () => {
    const { feed, runRefresh } = await setup();
    await feed.getState().refreshNow();
    expect(runRefresh).toHaveBeenCalledTimes(1);
    runRefresh.mockRejectedValueOnce(new Error('No refresh command set'));
    await feed.getState().refreshNow();
    expect(feed.getState().refresh).toMatchObject({ state: 'error', error: 'No refresh command set' });
  });

  it('enableClaudeCode saves the Claude Code command and asks it right away', async () => {
    const { feed, runRefresh, enableClaudeCode } = await setup();
    await feed.getState().enableClaudeCode();
    expect(enableClaudeCode).toHaveBeenCalledTimes(1);
    expect(feed.getState()).toMatchObject({ refreshCommand: 'claude -p "go"', intervalMin: 20 });
    expect(runRefresh).toHaveBeenCalledTimes(1);
  });

  it('enableClaudeCode reports a failure as an error status', async () => {
    const { feed, runRefresh, enableClaudeCode } = await setup();
    enableClaudeCode.mockRejectedValueOnce(new Error('could not write ai.json'));
    await feed.getState().enableClaudeCode();
    expect(feed.getState().refresh).toMatchObject({ state: 'error', error: 'could not write ai.json' });
    expect(runRefresh).not.toHaveBeenCalled();
  });

  it('setItems refuses a non-array payload without touching the list', async () => {
    const { feed } = await setup();
    const before = feed.getState().items.map((i) => i.id);
    const syncsBefore = feed.getState().syncs;
    await expect(feed.getState().setItems('slack', { oops: true }, null)).rejects.toThrow(/array/);
    expect(feed.getState().items.map((i) => i.id)).toEqual(before);
    expect(feed.getState().syncs).toEqual(syncsBefore);
  });

  it('setItems marks its source done while a refresh runs, once per source', async () => {
    const { feed } = await setup();
    feed.getState().setRefresh({ state: 'running', at: new Date().toISOString(), error: null });
    await feed.getState().setItems('slack', [], null);
    await feed.getState().setItems('gmail', [], null);
    await feed.getState().setItems('slack', [], null);
    expect(feed.getState().refresh.done).toEqual(['slack', 'gmail']);
    feed.getState().setRefresh({ state: 'running', at: new Date().toISOString(), error: null });
    expect(feed.getState().refresh.done ?? []).toEqual([]);
  });

  it('setItems outside a refresh run leaves the refresh status alone', async () => {
    const { feed } = await setup();
    const before = feed.getState().refresh;
    await feed.getState().setItems('slack', [], null);
    expect(feed.getState().refresh).toBe(before);
  });

  it('setItems keeps an existing item whose new version was refused', async () => {
    const { feed } = await setup();
    await feed.getState().setItems('slack', [{ external_id: 'a', title: '' }, { external_id: 'b', title: 'Send slides' }], null);
    expect(feed.getState().items.map((i) => i.externalId).sort()).toEqual(['a', 'b']);
  });

  describe('promises from a note', () => {
    const note = (id: string) => ({ id, title: 'Budget call', day: '2026-12-03', people: ['Sara Lindqvist'] });
    const mine = (who: string, what: string, due: string | null = null): FoundPromise => ({ direction: 'mine', who, what, due, quote: null });
    const local = (items: FeedItem[]) => items.filter((i) => i.source === LOCAL_SOURCE);

    it('become open asks (and owed items) of the local source, without counting as an AI that wrote the feed', async () => {
      const { feed } = await setup();
      await feed.getState().proposePromises(note('m1'), [mine('Sara', 'Send the budget draft'), { ...mine('Ines', 'Share the slides'), direction: 'theirs' }]);
      expect(local(feed.getState().items)).toEqual([
        expect.objectContaining({ who: 'Sara Lindqvist', title: 'Send the budget draft', where: 'Budget call', status: 'open', data: expect.objectContaining({ kind: 'ask' }) }),
        expect.objectContaining({ who: 'Ines', title: 'Share the slides', data: expect.objectContaining({ kind: 'owed' }) }),
      ]);
      expect(feed.getState().syncs.map((s) => s.source)).toEqual(['slack']);
    });

    it('a note read again replaces its own open promises and leaves the other notes’ and the AI’s alone', async () => {
      const { feed } = await setup();
      await feed.getState().proposePromises(note('m1'), [mine('Sara', 'Send the budget draft')]);
      await feed.getState().proposePromises(note('m2'), [mine('Sara', 'Book the venue')]);
      await feed.getState().proposePromises(note('m1'), [mine('Sara', 'Call the bank')]);
      expect(local(feed.getState().items).map((i) => i.title).sort()).toEqual(['Book the venue', 'Call the bank']);
      expect(feed.getState().items.filter((i) => i.source === 'slack')).toHaveLength(2);
    });

    it('one marked done stays done when the note is read again in other words', async () => {
      const { feed } = await setup();
      await feed.getState().proposePromises(note('m1'), [mine('Sara', 'Send the budget draft')]);
      await feed.getState().dismiss(local(feed.getState().items)[0].id);
      await feed.getState().proposePromises(note('m1'), [mine('Sara', 'Send Sara the budget draft')]);
      expect(local(feed.getState().items)).toEqual([]);
    });

    it('two notes read at once both land', async () => {
      const { feed } = await setup();
      await Promise.all([
        feed.getState().proposePromises(note('m1'), [mine('Sara', 'Send the budget draft')]),
        feed.getState().proposePromises(note('m2'), [mine('Sara', 'Book the venue')]),
      ]);
      expect(local(feed.getState().items)).toHaveLength(2);
    });

    it('T puts the to-do in today’s note on the promise’s due day, linked to the note it came from', async () => {
      const { ws, feed, repos } = await setup();
      const meeting = await repos.objects.create({ typeId: ws.getState().pageTypeId, title: 'Budget call' });
      await ws.getState().loadObjects();
      const due = addDays(todayIso(), 2);
      await feed.getState().proposePromises(note(meeting.id), [mine('Sara', 'Send the budget draft', due)]);
      await feed.getState().toDaily(local(feed.getState().items)[0].id);
      expect((await todaysTodos(ws)).find((t) => t.text.startsWith('Send the budget draft'))?.date).toBe(due);
      expect((await repos.links.findBacklinks(meeting.id)).map((b) => b.sourceObjectTitle)).toEqual([todayIso()]);
    });

    it('a promise like one marked Not relevant stays off the Home, and out of what proposePromises says it showed', async () => {
      const { feed } = await setup();
      await feed.getState().proposePromises(note('m1'), [mine('Sara', 'Send the budget draft')]);
      await feed.getState().mute(local(feed.getState().items)[0].id, 'similar');
      const shown = await feed.getState().proposePromises(note('m2'), [mine('Sara', 'Send Sara the budget draft'), mine('Sara', 'Book the venue')]);
      expect(shown.map((p) => p.what)).toEqual(['Book the venue']);
      expect(local(feed.getState().items).map((i) => i.title)).toEqual(['Book the venue']);
    });
  });

  describe('Not relevant', () => {
    const threads = [
      { kind: 'ask', external_id: 'p', who: 'Jordan Reyes', ask: 'Join the Friday lunch poll', url: 'https://slack.com/p' },
      { kind: 'ask', external_id: 'q', who: 'Jordan Reyes', ask: 'Review the Q1 budget draft', url: 'https://slack.com/q' },
    ];
    const titles = (feed: Awaited<ReturnType<typeof setup>>['feed']) => feed.getState().items.map((i) => i.title);

    it('similar hides the row and the same person’s rows about the same thing from any source; Undo brings them back', async () => {
      const { feed, repos } = await setup();
      await feed.getState().setItems('slack', threads, null);
      await feed.getState().setItems('gmail', [{ kind: 'ask', external_id: 'g', who: 'Jordan Reyes', ask: 'Answer the Friday lunch poll', url: 'https://mail.google.com/g' }], null);
      const poll = feed.getState().items.find((i) => i.externalId === 'p')!;
      await feed.getState().mute(poll.id, 'similar');
      expect(titles(feed)).toEqual(['Review the Q1 budget draft']);
      expect(feed.getState().lastDone).toMatchObject({ id: poll.id, who: 'Jordan Reyes', mute: { scope: 'similar', source: 'slack', title: 'Join the Friday lunch poll' } });
      // Hidden, not closed: the row is still open underneath, so taking the mute back shows it as it was.
      expect((await repos.feed.all()).find((i) => i.id === poll.id)!.status).toBe('open');
      await feed.getState().undoDone();
      expect(titles(feed)).toHaveLength(3);
      expect(await repos.feed.mutes()).toEqual([]);
    });

    it('person hides everything from them in that source only; unmute shows it again', async () => {
      const { feed } = await setup();
      await feed.getState().setItems('slack', threads, null);
      await feed.getState().setItems('gmail', [{ kind: 'ask', external_id: 'g', who: 'Jordan Reyes', ask: 'Sign the contract', url: 'https://mail.google.com/g' }], null);
      await feed.getState().mute(feed.getState().items.find((i) => i.externalId === 'p')!.id, 'person');
      expect(titles(feed)).toEqual(['Sign the contract']);
      await feed.getState().unmute(feed.getState().mutes[0].id);
      expect(titles(feed)).toHaveLength(3);
    });

    it('a muted row closed earlier does not count as kept', async () => {
      const { feed } = await setup();
      await feed.getState().setItems('slack', threads, null);
      const poll = feed.getState().items.find((i) => i.externalId === 'p')!;
      await feed.getState().dismiss(poll.id);
      await feed.getState().setItems('slack', [...threads, { kind: 'ask', external_id: 'r', who: 'Jordan Reyes', ask: 'Vote in the Friday lunch poll', url: 'https://slack.com/r' }], null);
      await feed.getState().mute(feed.getState().items.find((i) => i.externalId === 'r')!.id, 'similar');
      expect(feed.getState().closed.map((i) => i.externalId)).not.toContain('p');
    });
  });
});
