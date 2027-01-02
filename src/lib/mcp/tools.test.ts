// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { makeMcpDeps } from './testDeps';
import { testAccount, testConnector } from '../ai/testAccount';
import { REFRESH_HOME_RULES, SERVER_INSTRUCTIONS } from './rules';
import { extractTodos } from '../editor/doc';
import { addDays, todayIso } from '../date/day';
import { getSchema } from '@tiptap/core';
import { richDocExtensions } from '../editor/extensions';
import type { ProseMirrorJSON } from '../../types/domain';
import { PREP_DAY, seedPrep } from '../calendar/prepFixtures';

describe('MCP tools', () => {
  it('home_set_items then home_get_items round-trips and includes rules', async () => {
    const { tool, rpc, feed, session } = await makeMcpDeps();
    await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'Cursor' } });
    const res = await tool('home_set_items', { source: 'slack', items: [{ external_id: 'a', title: 'Check build', urgency: 'now' }, { title: 'no id' }] }, 'feed');
    expect(res).toEqual({ accepted: 1, removed: 0, rejected: [{ index: 1, reason: expect.any(String) }] });
    expect(feed.getState().syncs[0].clientName).toBe(session.clientName);

    await feed.getState().dismiss(feed.getState().items[0].id);
    await tool('home_set_items', { source: 'gmail', items: [{ external_id: 'm', title: 'Sign contract', urgency: 'today', rank: 2 }] }, 'feed');
    const got = await tool('home_get_items', {}, 'feed');
    expect(got.rules).toBe(REFRESH_HOME_RULES);
    expect(got.open).toEqual([expect.objectContaining({ source: 'gmail', external_id: 'm', title: 'Sign contract', urgency: 'today', rank: 2, last_activity_at: expect.any(String) })]);
    expect(got.closed).toEqual([{ source: 'slack', external_id: 'a', closed_at: expect.any(String) }]);
  });

  it('home_set_items refuses a missing or malformed source', async () => {
    const { tool } = await makeMcpDeps();
    expect(await tool('home_set_items', { items: [] })).toMatchObject({ isError: true });
    expect(await tool('home_set_items', { source: 'Slack Channel!', items: [] })).toMatchObject({ isError: true });
  });

  it('home_set_items takes what someone owes the person', async () => {
    const { tool, feed } = await makeMcpDeps();
    const res = await tool('home_set_items', { source: 'gmail', items: [{ kind: 'owed', external_id: 'o', who: 'Noor', title: 'Send the venue quote' }] }, 'feed');
    expect(res).not.toMatchObject({ isError: true });
    expect(feed.getState().items.map((i) => i.data.kind)).toEqual(['owed']);
  });

  it("home_set_items refuses Annoto's own source, so no client can overwrite the promises found in the notes", async () => {
    const { tool } = await makeMcpDeps();
    const res = await tool('home_set_items', { source: 'annoto', items: [] }, 'feed');
    expect(res).toMatchObject({ isError: true });
    expect(JSON.stringify(res)).toContain("Annoto's own");
  });

  it('get_daily returns empty text and creates nothing when the day has no note', async () => {
    const { tool, workspace } = await makeMcpDeps();
    const before = workspace.getState().objects.length;
    expect(await tool('get_daily', { date: '2026-01-02' })).toEqual({ date: '2026-01-02', text: '' });
    expect(await tool('get_daily')).toEqual({ date: todayIso(), text: '' });
    expect(workspace.getState().objects.length).toBe(before);
  });

  it("add_todo appends a dated todo to today's daily", async () => {
    const { tool, workspace } = await makeMcpDeps();
    const tomorrow = addDays(todayIso(), 1);
    const res = await tool('add_todo', { text: 'Reply to Marco', date: tomorrow, url: 'https://slack.com/x' });
    expect(res).toEqual({ id: expect.any(String) });
    const st = workspace.getState();
    const daily = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())!;
    const todo = extractTodos(await st.getDoc(daily.id)).find((t) => t.taskId === res.id);
    expect(todo).toMatchObject({ text: expect.stringContaining('Reply to Marco'), date: tomorrow });
    expect(st.tasks.some((t) => t.taskId === res.id)).toBe(true);
    expect((await tool('get_daily')).text).toContain('Reply to Marco');
  });

  it('add_todo sets a time on the due day, today without one, and list_tasks says it', async () => {
    const { tool } = await makeMcpDeps();
    const tomorrow = addDays(todayIso(), 1);
    const dated = await tool('add_todo', { text: 'Call the bank', date: tomorrow, time: '09:30' });
    const today = await tool('add_todo', { text: 'Stand-up', time: '15:00' });
    const { tasks } = await tool('list_tasks', {});
    expect(tasks.find((t: { id: string }) => t.id === dated.id)).toMatchObject({ date: tomorrow, time: '09:30' });
    expect(tasks.find((t: { id: string }) => t.id === today.id)).toMatchObject({ date: todayIso(), time: '15:00' });
  });

  it('add_todo refuses a time that is not HH:MM, 24-hour', async () => {
    const { tool } = await makeMcpDeps();
    for (const time of ['9am', '9:30', '24:00', '12:60']) {
      expect(await tool('add_todo', { text: 'x', time })).toMatchObject({ isError: true, text: expect.stringContaining('HH:MM') });
    }
  });

  it('add_todo rejects a malformed date or a non-https url', async () => {
    const { tool } = await makeMcpDeps();
    expect(await tool('add_todo', { text: 'x', date: 'Friday' })).toMatchObject({ isError: true });
    expect(await tool('add_todo', { text: 'x', url: 'javascript:alert(1)' })).toMatchObject({ isError: true });
    expect(await tool('add_todo', { text: '  ' })).toMatchObject({ isError: true });
  });

  it('create_object refuses unknown types and Daily Note with isError', async () => {
    const { tool } = await makeMcpDeps();
    const unknown = await tool('create_object', { type_name: 'Spaceship', title: 'x' });
    expect(unknown).toMatchObject({ isError: true, text: expect.stringContaining('Page') });
    expect(await tool('create_object', { type_name: 'Daily Note', title: 'x' })).toMatchObject({ isError: true });
  });

  it('create_object, search and get_object work together', async () => {
    const { tool } = await makeMcpDeps();
    const { id } = await tool('create_object', { type_name: 'page', title: 'OEM launch plan', text: 'Ship on Friday' });
    const { results: hits } = await tool('search', { query: 'launch' });
    expect(hits).toEqual([expect.objectContaining({ id, title: 'OEM launch plan', type: 'Page' })]);
    expect(await tool('get_object', { id })).toMatchObject({ id, title: 'OEM launch plan', type: 'Page', properties: {}, text: expect.stringContaining('Ship on Friday') });
    expect(await tool('get_object', { id: 'missing' })).toMatchObject({ isError: true });
  });

  it('search also finds by meaning when it is on, says which is which, and can be asked for the words alone', async () => {
    const near: { objectId: string; score: number; pieces: number[] }[] = [];
    const { tool } = await makeMcpDeps({ meaning: { near: async () => near, alike: async () => [] } });
    const { id: words } = await tool('create_object', { type_name: 'page', title: 'Retreat reading', text: 'Moscow, 1812.' });
    const { id: meaning } = await tool('create_object', { type_name: 'page', title: 'Budget call', text: 'The offsite is in Lucca.' });
    near.push({ objectId: words, score: 0.5, pieces: [0] }, { objectId: meaning, score: 0.45, pieces: [0] });
    expect(await tool('search', { query: 'retreat' })).toEqual({
      results: [
        expect.objectContaining({ id: words, found_by: 'words' }),
        { id: meaning, title: 'Budget call', type: 'Page', snippet: 'The offsite is in Lucca.', found_by: 'meaning' },
      ],
      by_meaning: true,
    });
    expect(await tool('search', { query: 'retreat', by_meaning: false })).toEqual({ results: [expect.objectContaining({ id: words })], by_meaning: false });
    expect(await tool('search', { query: 'retreat', by_meaning: 'yes' })).toMatchObject({ isError: true });
  });

  it('search says when the notes were not searched by meaning', async () => {
    const { tool } = await makeMcpDeps();
    expect(await tool('search', { query: 'retreat' })).toEqual({ results: [], by_meaning: false });
  });

  it('get_object shows a linked object by its title now, after a rename', async () => {
    const { tool } = await makeMcpDeps();
    const { id: rome } = await tool('create_object', { type_name: 'page', title: 'Rome' });
    const { id: trip } = await tool('create_object', { type_name: 'page', title: 'Trip', blocks: [{ type: 'paragraph', text: 'See [[Rome]]' }] });
    await tool('update_object', { id: rome, title: 'Roma' });
    expect(await tool('get_object', { id: trip })).toMatchObject({ text: 'See Roma' });
  });

  it('list_tasks filters by state and due date', async () => {
    const { tool } = await makeMcpDeps();
    const soon = addDays(todayIso(), 1);
    const late = addDays(todayIso(), 30);
    await tool('add_todo', { text: 'Soon', date: soon });
    await tool('add_todo', { text: 'Late', date: late });
    const { tasks: due } = await tool('list_tasks', { state: 'not_done', due_before: addDays(todayIso(), 2) });
    expect(due.map((t: { text: string }) => t.text)).toContain('Soon');
    expect(due.map((t: { text: string }) => t.text)).not.toContain('Late');
    expect(due[0]).toEqual(expect.objectContaining({ id: expect.any(String), state: 'open', source_title: expect.any(String) }));
  });

  it('capture_inbox files a new inbox object', async () => {
    const { tool, workspace } = await makeMcpDeps();
    expect(await tool('capture_inbox', { title: 'Idea from Slack', text: 'details' })).toEqual({ ok: true });
    expect(workspace.getState().inboxObjects.map((o) => o.title)).toContain('Idea from Slack');
  });

  it('home_set_items with a malformed items field is an error and writes nothing', async () => {
    const { tool, feed } = await makeMcpDeps();
    await tool('home_set_items', { source: 'slack', items: [{ external_id: 'a', title: 'Keep me' }] });
    expect(await tool('home_set_items', { source: 'slack', items: 'oops' })).toMatchObject({ isError: true, text: expect.stringMatching(/array/) });
    expect(feed.getState().items.map((i) => i.title)).toEqual(['Keep me']);
  });

  it('home_get_items hands AI clients what the person marked Not relevant, and leaves those rows out of open', async () => {
    const { tool, feed } = await makeMcpDeps();
    await tool('home_set_items', { source: 'slack', items: [
      { kind: 'ask', external_id: 'p', who: 'Jordan Reyes', ask: 'Join the Friday lunch poll' },
      { kind: 'ask', external_id: 'd', who: 'Noor Haddad', ask: 'Review the deck' },
    ] }, 'feed');
    const [poll, deck] = ['p', 'd'].map((x) => feed.getState().items.find((i) => i.externalId === x)!.id);
    await feed.getState().mute(poll, 'similar');
    await feed.getState().mute(deck, 'person');
    const got = await tool('home_get_items', {}, 'feed');
    expect(got.muted).toEqual(expect.arrayContaining([
      { who: 'Jordan Reyes', about: 'Join the Friday lunch poll' },
      { who: 'Noor Haddad', source: 'slack' },
    ]));
    expect(got.open).toEqual([]);
    expect(got.rules).toContain('"muted"');
  });

  it('list_promises reads the promises found in notes, with their note, and leaves out the muted and the AI’s asks', async () => {
    const { tool, feed, workspace } = await makeMcpDeps();
    const st = workspace.getState();
    const meeting = await st.createObject(st.pageTypeId, 'Budget call');
    await feed.getState().setItems('slack', [{ kind: 'ask', external_id: 'a', who: 'Jordan Reyes', ask: 'Review the deck' }], null);
    await feed.getState().proposePromises({ id: meeting, title: 'Budget call', day: '2026-12-03', people: [] }, [
      { direction: 'mine', who: 'Maya Chen', what: 'Send the final headcount', due: '2026-12-07', quote: 'You send Maya the final headcount' },
      { direction: 'theirs', who: 'Sam Lee', what: 'Book the train', due: null, quote: null },
      { direction: 'mine', who: 'Noor Haddad', what: 'Vote in the lunch poll', due: null, quote: null },
    ]);
    const poll = feed.getState().items.find((i) => i.title === 'Vote in the lunch poll')!;
    await feed.getState().mute(poll.id, 'similar');
    await feed.getState().dismiss(feed.getState().items.find((i) => i.title === 'Book the train')!.id);

    const open = await tool('list_promises', {});
    expect(open.promises).toEqual([expect.objectContaining({
      direction: 'mine', who: 'Maya Chen', what: 'Send the final headcount', due: '2026-12-07', status: 'open',
      quote: 'You send Maya the final headcount', note: { id: meeting, title: 'Budget call' },
    })]);
    expect((await tool('list_promises', { status: 'closed' })).promises).toEqual([expect.objectContaining({ direction: 'theirs', who: 'Sam Lee', status: 'done' })]);
    expect((await tool('list_promises', { status: 'all' })).promises).toHaveLength(2);
    expect(await tool('list_promises', { status: 'late' })).toMatchObject({ isError: true });
    expect(await tool('list_promises', {}, 'feed')).toMatchObject({ rpcError: expect.anything() });
  });

  it('home_get_items lists known ClickUp projects for reuse', async () => {
    const { tool } = await makeMcpDeps();
    await tool('home_set_items', { source: 'clickup', items: [
      { kind: 'project', external_id: 'orion-pro', name: 'Orion Pro' },
      { kind: 'task', external_id: '86x', title: 'Pricing page', project_id: 'orion-pro' },
    ] }, 'feed');
    const got = await tool('home_get_items', {}, 'feed');
    expect(got.known_projects).toEqual([{ external_id: 'orion-pro', name: 'Orion Pro' }]);
  });

  it('an account reads and writes only its own rows, under plain source names', async () => {
    const { tool, feed, session } = await makeMcpDeps();
    await tool('home_set_items', { source: 'gmail', items: [{ kind: 'ask', external_id: 'm1', who: 'Ada Lovelace', ask: 'Sign the lease' }, { kind: 'project', external_id: 'lease', name: 'New office' }] }, 'feed');
    session.account = 'b2';
    feed.getState().setAccounts([testAccount({ id: 'b2', connectors: [testConnector('Gmail'), testConnector('Slack', { on: false })] })]);
    expect(await tool('home_get_items', {}, 'feed')).toMatchObject({ open: [], known_projects: [] });
    await tool('home_set_items', { source: 'gmail', items: [{ kind: 'ask', external_id: 'm2', who: 'Noor Haddad', ask: 'Review the deck' }] }, 'feed');
    expect((await tool('home_get_items', {}, 'feed')).open).toEqual([expect.objectContaining({ source: 'gmail', external_id: 'm2' })]);
    expect(feed.getState().items.map((i) => [i.source, i.externalId]).sort()).toEqual([['gmail', 'lease'], ['gmail', 'm1'], ['gmail@b2', 'm2']]);
    // Turned off while a run was going: its rows must not come back.
    expect(await tool('home_set_items', { source: 'slack', items: [] }, 'feed')).toMatchObject({ isError: true, text: expect.stringContaining('turned "slack" off') });
    feed.getState().setAccounts([]);
    expect(await tool('home_set_items', { source: 'gmail', items: [] }, 'feed')).toMatchObject({ isError: true, text: expect.stringContaining('was removed') });
  });

  it('a client connected by hand cannot take over a source an account fills', async () => {
    const { tool, feed } = await makeMcpDeps();
    feed.getState().setAccounts([testAccount()]);
    expect(await tool('home_set_items', { source: 'gmail', items: [] }, 'full')).toMatchObject({ isError: true });
    expect(await tool('home_set_items', { source: 'notion', items: [] }, 'full')).toMatchObject({ accepted: 0 });
  });

  it('home_set_items schema accepts kind and the new fields', async () => {
    const { rpc } = await makeMcpDeps();
    const list = await rpc('tools/list', {}, 'feed');
    const setItems = list.result.tools.find((t: { name: string }) => t.name === 'home_set_items');
    const fields = Object.keys(setItems.inputSchema.properties.items.items.properties);
    expect(fields).toEqual(expect.arrayContaining(['kind', 'who_org', 'ask', 'related', 'key', 'status', 'reason', 'project_id', 'project_name', 'name', 'open_count', 'overdue_count', 'next_due', 'top_tasks', 'excerpt']));
    expect(setItems.inputSchema.properties.items.items.required).toEqual(['external_id']);
  });

  describe('rich objects', () => {
    async function withProps() {
      const ctx = await makeMcpDeps();
      const st = ctx.workspace.getState();
      const typeId = await st.createType({ name: 'Plan' });
      await st.updateType(typeId, { properties: [
        { id: 'p-type', name: 'Type', kind: 'label', choices: ['Work', 'Personal'] },
        { id: 'p-start', name: 'Start', kind: 'date' },
      ] });
      expect(ctx.workspace.getState().error).toBeNull();
      return ctx;
    }

    it('create_object builds native blocks, sets properties and returns task ids', async () => {
      const { tool, workspace } = await withProps();
      const target = await tool('create_object', { type_name: 'Page', title: 'Taxes' });
      const res = await tool('create_object', {
        type_name: 'Plan', title: 'Finances',
        properties: { type: 'Personal', Start: '2026-11-24' },
        blocks: [
          { type: 'heading', text: 'Goals', icon: 'target' },
          { type: 'paragraph', text: 'See [[Taxes]] and **net**' },
          { type: 'tasks', items: [{ text: 'F24', due: '2026-11-30' }, 'IMU'] },
          { type: 'decision', name: 'Silver', options: [{ title: 'Keep', pros: ['zero taxes'] }, { title: 'Sell' }], chosen: 'Keep', why: 'deferral' },
        ],
      });
      expect(res.task_ids).toHaveLength(2);
      const st = workspace.getState();
      const o = st.objects.find((x) => x.id === res.id)!;
      expect(o.properties).toMatchObject({ 'p-type': 'Personal', 'p-start': '2026-11-24' });
      const doc = await st.getDoc(res.id);
      const json = JSON.stringify(doc);
      expect(doc.content!.map((n: { type: string }) => n.type)).toEqual(['heading', 'paragraph', 'taskList', 'decision']);
      expect(json).toContain(`"targetId":"${target.id}"`);
      expect(json).toContain('"date":"2026-11-30"');
      expect(doc.content![3].attrs!.chosen).toBe('a');
    });

    it('rejects bad blocks and properties without creating anything', async () => {
      const { tool, workspace } = await withProps();
      const before = workspace.getState().objects.length;
      expect(await tool('create_object', { type_name: 'Page', title: 'x', blocks: [{ type: 'spaceship' }] })).toMatchObject({ isError: true });
      expect(await tool('create_object', { type_name: 'Page', title: 'x', blocks: [{ type: 'table' }] })).toMatchObject({ isError: true });
      expect(await tool('create_object', { type_name: 'Page', title: 'x', blocks: [{ type: 'tasks', items: [{ text: 'a', due: 'tomorrow' }] }] })).toMatchObject({ isError: true });
      expect(workspace.getState().objects.length).toBe(before);
      const bad = await tool('create_object', { type_name: 'Plan', title: 'y', properties: { Type: 'Hobby' } });
      expect(bad).toMatchObject({ isError: true });
      expect(bad.text).toContain('Work, Personal');
    });

    it('update_object renames, appends and replaces', async () => {
      const { tool, workspace } = await withProps();
      const { id } = await tool('create_object', { type_name: 'Plan', title: 'A', blocks: [{ type: 'paragraph', text: 'uno' }] });
      await tool('update_object', { id, title: 'B', properties: { Type: 'Work' }, blocks: [{ type: 'divider' }] });
      let st = workspace.getState();
      expect(st.objects.find((o) => o.id === id)!.title).toBe('B');
      expect((await st.getDoc(id)).content!.map((n: { type: string }) => n.type)).toEqual(['paragraph', 'horizontalRule']);
      await tool('update_object', { id, mode: 'replace', blocks: [{ type: 'quote', text: 'new' }] });
      st = workspace.getState();
      expect((await st.getDoc(id)).content!.map((n: { type: string }) => n.type)).toEqual(['blockquote']);
      expect(await tool('update_object', { id: 'nope' })).toMatchObject({ isError: true });
    });

    it('update_task changes state and due, and clears due', async () => {
      const { tool } = await makeMcpDeps();
      const { id, task_ids } = await tool('create_object', { type_name: 'Page', title: 'T', blocks: [{ type: 'tasks', items: ['a', { text: 'b', due: '2026-12-01' }] }] });
      expect(await tool('update_task', { id: task_ids[0], state: 'done', due: '2026-12-16' })).toMatchObject({ state: 'done', due: '2026-12-16' });
      expect(await tool('update_task', { id: task_ids[1], due: null })).toMatchObject({ due: null });
      const { tasks } = await tool('list_tasks', {});
      const mine = tasks.filter((t: { object_id: string }) => t.object_id === id);
      expect(mine.find((t: { id: string }) => t.id === task_ids[1]).date).toBeNull();
      expect(await tool('update_task', { id: task_ids[0] })).toMatchObject({ isError: true });
      expect(await tool('update_task', { id: 'nope', state: 'done' })).toMatchObject({ isError: true });
    });
    it('update_task on a repeating todo keeps the rule on a new due day, and done adds the next one', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Chores' });
      const rule = 'FREQ=WEEKLY;BYDAY=MO';
      await workspace.getState().replaceDoc(id, { type: 'doc', content: [{ type: 'taskList', content: [{
        type: 'taskItem', attrs: { id: 'bins', state: 'open', checked: false },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bins out ' }, { type: 'dueDate', attrs: { date: '2030-01-07', label: rule, repeat: rule } }] }],
      }] }] });
      await tool('update_task', { id: 'bins', due: '2030-01-14' });
      const mine = (await tool('list_tasks', {})).tasks.filter((t: { object_id: string }) => t.object_id === id);
      expect(mine).toEqual([expect.objectContaining({ id: 'bins', date: '2030-01-14', repeat: 'Every Monday' })]);
      await tool('update_task', { id: 'bins', state: 'done' });
      const row = (t: { state: string; date: string; repeat: string | null }) => [t.state, t.date, t.repeat];
      const listed = async (state: string) =>
        (await tool('list_tasks', { state })).tasks.filter((t: { object_id: string }) => t.object_id === id).map(row);
      expect(await listed('done')).toEqual([['done', '2030-01-14', null]]);
      expect(await listed('not_done')).toEqual([['open', '2030-01-21', 'Every Monday']]);
    });
    it('update_task keeps a todo\'s time on a new due day, and list_tasks says it', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Calls' });
      await workspace.getState().replaceDoc(id, { type: 'doc', content: [{ type: 'taskList', content: [{
        type: 'taskItem', attrs: { id: 'dentist', state: 'open', checked: false },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call the dentist ' }, { type: 'dueDate', attrs: { date: '2030-01-07', label: '', time: '09:30' } }] }],
      }] }] });
      await tool('update_task', { id: 'dentist', due: '2030-01-08' });
      const mine = (await tool('list_tasks', {})).tasks.filter((t: { object_id: string }) => t.object_id === id);
      expect(mine).toEqual([expect.objectContaining({ id: 'dentist', date: '2030-01-08', time: '09:30' })]);
    });

    it('update_task sets and clears a time, keeping the due day and the rule', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Calls' });
      const rule = 'FREQ=WEEKLY;BYDAY=MO';
      await workspace.getState().replaceDoc(id, { type: 'doc', content: [{ type: 'taskList', content: [{
        type: 'taskItem', attrs: { id: 'bins', state: 'open', checked: false },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bins out ' }, { type: 'dueDate', attrs: { date: '2030-01-07', label: rule, repeat: rule } }] }],
      }] }] });
      const listed = async () => (await tool('list_tasks', {})).tasks.find((t: { id: string }) => t.id === 'bins');
      expect(await tool('update_task', { id: 'bins', time: '07:15' })).toMatchObject({ due: '2030-01-07', time: '07:15' });
      expect(await listed()).toMatchObject({ date: '2030-01-07', time: '07:15', repeat: 'Every Monday' });
      expect(await tool('update_task', { id: 'bins', due: '2030-01-14', time: '08:00' })).toMatchObject({ due: '2030-01-14', time: '08:00' });
      expect(await tool('update_task', { id: 'bins', time: null })).toMatchObject({ due: '2030-01-14', time: null });
      expect(await listed()).toMatchObject({ date: '2030-01-14', time: null, repeat: 'Every Monday' });
    });

    it('update_task refuses a time on a todo with no due day, or with the due day removed', async () => {
      const { tool } = await makeMcpDeps();
      const { task_ids } = await tool('create_object', { type_name: 'Page', title: 'T', blocks: [{ type: 'tasks', items: ['undated', { text: 'dated', due: '2030-01-07' }] }] });
      expect(await tool('update_task', { id: task_ids[0], time: '09:00' })).toMatchObject({ isError: true, text: expect.stringContaining('due day') });
      expect(await tool('update_task', { id: task_ids[1], due: null, time: '09:00' })).toMatchObject({ isError: true });
      expect(await tool('update_task', { id: task_ids[1], time: '9am' })).toMatchObject({ isError: true, text: expect.stringContaining('HH:MM') });
      expect(await tool('update_task', { id: task_ids[0], due: '2030-01-07', time: '09:00' })).toMatchObject({ due: '2030-01-07', time: '09:00' });
    });

    it('create_object builds numbered lists, trackers, link previews and embeds', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const target = await tool('create_object', { type_name: 'Page', title: 'Taxes' });
      const { id } = await tool('create_object', { type_name: 'Page', title: 'X', blocks: [
        { type: 'numbered', items: ['uno', 'due'] },
        { type: 'tracker', name: 'Deadlines', value: 1, goal: 4 },
        { type: 'link', url: 'https://example.com', title: 'Example' },
        { type: 'embed', title: 'Taxes' },
      ] });
      const doc = await workspace.getState().getDoc(id);
      expect(doc.content!.map((n) => n.type)).toEqual(['orderedList', 'tracker', 'linkPreview', 'objectEmbed']);
      expect(doc.content![1].attrs).toMatchObject({ value: 1, goal: 4 });
      expect(doc.content![3].attrs).toEqual({ objectId: target.id });
      for (const bad of [{ type: 'tracker', name: 't', goal: 0 }, { type: 'tracker', name: 't', value: 108, goal: 5400 }, { type: 'tracker', name: 't', value: 1.5, goal: 4 },{ type: 'link', url: 'http://x' }, { type: 'embed', title: 'Nessuna' }])
        expect(await tool('create_object', { type_name: 'Page', title: 'y', blocks: [bad] })).toMatchObject({ isError: true });
    });
  });
  describe('tables', () => {
    const schema = getSchema(richDocExtensions(''));

    it('create_object writes a table the editor accepts: header row, inline marks, short rows padded', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const target = await tool('create_object', { type_name: 'Page', title: 'Offers' });
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Banks', blocks: [
        { type: 'table', rows: [['Bank', 'Rate', 'Fee'], ['Alpha', '**3.1%**', 0], ['Beta', 'see [[Offers]]']] },
      ] });
      const doc = await workspace.getState().getDoc(id);
      schema.nodeFromJSON(doc).check();
      const [table] = doc.content!;
      expect(table.type).toBe('table');
      expect(table.content!.map((r) => r.content!.map((c) => c.type))).toEqual([
        ['tableHeader', 'tableHeader', 'tableHeader'], ['tableCell', 'tableCell', 'tableCell'], ['tableCell', 'tableCell', 'tableCell'],
      ]);
      const json = JSON.stringify(table);
      expect(json).toContain('"text":"3.1%","marks":[{"type":"bold"}]');
      expect(json).toContain('"text":"0"');
      expect(json).toContain(`"targetId":"${target.id}"`);
    });

    it('header false makes every row a body row', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'T', blocks: [{ type: 'table', header: false, rows: [['a', 'b']] }] });
      const doc = await workspace.getState().getDoc(id);
      expect(doc.content![0].content![0].content!.map((c) => c.type)).toEqual(['tableCell', 'tableCell']);
    });

    it('rejects a malformed table', async () => {
      const { tool } = await makeMcpDeps();
      for (const bad of [
        { type: 'table', rows: [] },
        { type: 'table', rows: ['a, b'] },
        { type: 'table', rows: [[]] },
        { type: 'table', rows: [['a', { x: 1 }]] },
        { type: 'table', rows: [Array.from({ length: 21 }, () => 'c')] },
        { type: 'table', rows: [['a']], header: 'yes' },
      ]) expect(await tool('create_object', { type_name: 'Page', title: 'y', blocks: [bad] })).toMatchObject({ isError: true });
    });

    it('get_object returns tables as table blocks that update_object takes back unchanged', async () => {
      const { tool, workspace } = await makeMcpDeps();
      await tool('create_object', { type_name: 'Page', title: 'Offers' });
      const written = { type: 'table', header: true, rows: [['Bank', 'Rate'], ['Alpha', '**3.1%** *fixed*'], ['Beta', '[site](https://beta.example) and [[Offers]]']] };
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Banks', blocks: [{ type: 'paragraph', text: 'Intro' }, written] });
      const got = await tool('get_object', { id });
      expect(got.tables).toEqual([written]);
      expect(got.text).toContain('Alpha | 3.1% fixed');

      await tool('update_object', { id, mode: 'replace', blocks: got.tables });
      const again = await tool('get_object', { id });
      expect(again.tables).toEqual([written]);
      expect(workspace.getState().error).toBeNull();
    });

    it('get_object reads a table made in the editor: no header row, merged cells spread, lists in a cell as lines', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Grid' });
      const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
      const cell = (content: ProseMirrorJSON[], attrs: object = {}) => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs }, content });
      await workspace.getState().saveDoc(id, { type: 'doc', content: [{ type: 'table', content: [
        { type: 'tableRow', content: [cell([p('wide')], { colspan: 2 }), cell([p('tall')], { rowspan: 2 })] },
        { type: 'tableRow', content: [cell([p('a')]), cell([{ type: 'bulletList', content: [{ type: 'listItem', content: [p('x')] }, { type: 'listItem', content: [p('y')] }] }])] },
      ] }] });
      const got = await tool('get_object', { id });
      expect(got.tables).toEqual([{ type: 'table', header: false, rows: [['wide', '', 'tall'], ['a', 'x y', '']] }]);
    });

    it('get_object leaves tables out when the body has none', async () => {
      const { tool } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Plain', text: 'no table' });
      expect(await tool('get_object', { id })).not.toHaveProperty('tables');
    });

    it('the tool descriptions and the writing guide mention tables, within the client limit', async () => {
      const { rpc, tool } = await makeMcpDeps();
      const { tools } = (await rpc('tools/list', {})).result;
      const byName = (n: string) => tools.find((t: { name: string }) => t.name === n);
      expect(byName('create_object').inputSchema.properties.blocks.description).toContain('table {rows');
      expect(byName('get_object').description).toContain('table blocks');
      for (const t of tools) {
        expect(t.description.length).toBeLessThan(2048); // Claude Code truncates tool descriptions at 2,048 chars
      }
      expect((await tool('get_writing_guide')).guide).toMatch(/- table: /);
    });
  });

  describe('callouts', () => {
    it('writes callouts the editor accepts and returns them in the shape it takes', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const written = [
        { type: 'callout', kind: 'attention', text: 'Book by **Friday**.' },
        { type: 'callout', kind: 'confirm', text: 'Which hotel?', blocks: [{ type: 'bullets', items: ['The lake hotel', 'The castle'] }] },
        { type: 'callout', kind: 'note', blocks: [{ type: 'bullets', items: ['Bring a coat'] }] },
      ];
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Trip', blocks: [{ type: 'quote', text: 'A plain quote' }, ...written, { type: 'callout', text: 'No kind' }] });
      const doc = await workspace.getState().getDoc(id);
      getSchema(richDocExtensions('')).nodeFromJSON(doc).check();
      expect(doc.content!.map((n) => n.attrs?.callout ?? null)).toEqual([null, 'attention', 'confirm', 'note', 'note']);
      const got = await tool('get_object', { id });
      expect(got.callouts).toEqual([...written, { type: 'callout', kind: 'note', text: 'No kind' }]);
      expect(got.text).toContain('Which hotel?');
      await tool('update_object', { id, mode: 'replace', blocks: got.callouts });
      expect((await tool('get_object', { id })).callouts).toEqual(got.callouts);
    });

    it('keeps a callout inside a toggle, and rejects one of an unknown kind or with nothing in it', async () => {
      const { tool } = await makeMcpDeps();
      const inner = { type: 'callout', kind: 'note', text: 'Doors close at nine.' };
      const { id } = await tool('create_object', { type_name: 'Page', title: 'FAQ', blocks: [{ type: 'toggle', text: 'When?', blocks: [inner] }] });
      expect((await tool('get_object', { id })).toggles[0].blocks).toEqual([inner]);
      for (const bad of [{ type: 'callout' }, { type: 'callout', kind: 'danger', text: 'x' }, { type: 'callout', blocks: [] }])
        expect(await tool('create_object', { type_name: 'Page', title: 'y', blocks: [bad] })).toMatchObject({ isError: true });
      const plain = await tool('create_object', { type_name: 'Page', title: 'Plain', text: 'none' });
      expect(await tool('get_object', { id: plain.id })).not.toHaveProperty('callouts');
    });

    it('the blocks schema, get_object and the writing guide mention callouts', async () => {
      const { rpc, tool } = await makeMcpDeps();
      const { tools } = (await rpc('tools/list', {})).result;
      const byName = (n: string) => tools.find((t: { name: string }) => t.name === n);
      expect(byName('create_object').inputSchema.properties.blocks.description).toContain('callout {kind: note|attention|confirm, text');
      expect(byName('get_object').description).toContain('callout blocks');
      expect((await tool('get_writing_guide')).guide).toMatch(/- callout: /);
    });
  });

  describe('toggles', () => {
    const schema = getSchema(richDocExtensions(''));

    it('create_object writes a toggle the editor accepts: its text the first line, its blocks inside, to-dos real tasks', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id, task_ids } = await tool('create_object', { type_name: 'Page', title: 'FAQ', blocks: [
        { type: 'toggle', text: 'Why the **move**?', blocks: [{ type: 'paragraph', text: 'Rent went up.' }, { type: 'tasks', items: ['Tell the team'] }, { type: 'toggle', text: 'Inner' }] },
      ] });
      const doc = await workspace.getState().getDoc(id);
      schema.nodeFromJSON(doc).check();
      const [toggle] = doc.content!;
      expect(toggle.type).toBe('toggle');
      expect(toggle.content!.map((n) => n.type)).toEqual(['paragraph', 'paragraph', 'taskList', 'toggle']);
      expect(JSON.stringify(toggle.content![0])).toContain('"text":"move","marks":[{"type":"bold"}]');
      expect(task_ids).toHaveLength(1);
    });

    it('get_object returns toggles as toggle blocks that update_object takes back unchanged', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const written = { type: 'toggle', text: 'Venues we ruled out', blocks: [
        { type: 'heading', level: 3, text: 'Too far' },
        { type: 'bullets', items: ['The lake hotel', 'The **castle**'] },
        { type: 'tasks', items: [{ text: 'Cancel the hold', state: 'open', due: '2026-12-10' }, { text: 'Ask Maya', state: 'done' }] },
        { type: 'table', header: true, rows: [['Venue', 'Why'], ['Farm', 'No rooms']] },
        { type: 'toggle', text: 'Inner', blocks: [{ type: 'paragraph', text: 'deep' }] },
        { type: 'divider' },
      ] };
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Offsite', blocks: [{ type: 'paragraph', text: 'Intro' }, written] });
      const got = await tool('get_object', { id });
      expect(got.toggles).toEqual([written]);
      expect(got.text).toContain('Venues we ruled out');
      expect(got.text).toContain('deep');

      await tool('update_object', { id, mode: 'replace', blocks: got.toggles });
      expect((await tool('get_object', { id })).toggles).toEqual([written]);
      expect(workspace.getState().error).toBeNull();
    });

    it('get_object leaves empty list items out of a toggle, so the blocks write back', async () => {
      const { tool, workspace } = await makeMcpDeps();
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Lists' });
      const p = (text?: string) => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) });
      const li = (text?: string) => ({ type: 'listItem', content: [p(text)] });
      await workspace.getState().saveDoc(id, { type: 'doc', content: [{ type: 'toggle', content: [p('Q'), { type: 'bulletList', content: [li('a'), li()] }, { type: 'bulletList', content: [li()] }, p()] }] });
      const got = await tool('get_object', { id });
      expect(got.toggles).toEqual([{ type: 'toggle', text: 'Q', blocks: [{ type: 'bullets', items: ['a'] }] }]);
      expect(await tool('update_object', { id, mode: 'replace', blocks: got.toggles })).not.toMatchObject({ isError: true });
    });

    it('rejects a toggle without text or nested too deep, and leaves toggles out when there are none', async () => {
      const { tool } = await makeMcpDeps();
      const deep = (n: number): object => ({ type: 'toggle', text: `level ${n}`, ...(n < 4 ? { blocks: [deep(n + 1)] } : {}) });
      for (const bad of [{ type: 'toggle' }, { type: 'toggle', text: 'x', blocks: 'no' }, deep(0)])
        expect(await tool('create_object', { type_name: 'Page', title: 'y', blocks: [bad] })).toMatchObject({ isError: true });
      const { id } = await tool('create_object', { type_name: 'Page', title: 'Plain', text: 'no toggle' });
      expect(await tool('get_object', { id })).not.toHaveProperty('toggles');
    });

    it('the blocks schema, get_object and the writing guide mention toggles', async () => {
      const { rpc, tool } = await makeMcpDeps();
      const { tools } = (await rpc('tools/list', {})).result;
      const byName = (n: string) => tools.find((t: { name: string }) => t.name === n);
      expect(byName('create_object').inputSchema.properties.blocks.description).toContain('toggle {text, blocks');
      expect(byName('get_object').description).toContain('toggle blocks');
      expect((await tool('get_writing_guide')).guide).toMatch(/- toggle: /);
    });
  });

  it('get_meeting_prep gives each meeting of the day its prep, with attendee names but never their addresses', async () => {
    const { tool, workspace, calendar, repos } = await makeMcpDeps();
    const s = await seedPrep(workspace);
    const at = (h: number) => new Date(2026, 9, 19, h).toISOString();
    await repos.calendar.replace('work', [{
      key: 'w1', calendarId: 'work', start: at(15), end: at(16), allDay: false, title: 'Weekly sync', location: null, description: null, videoUrl: null,
      attendees: [{ name: 'Ada L.', email: 'ada@example.com' }, { name: 'Me', email: 'me@example.com' }],
    }], new Date().toISOString());
    calendar.setState({ calendars: [{ id: 'work', name: 'Work', color: 'blue', host: 'example.com', address: 'me@example.com' }] });

    const res = await tool('get_meeting_prep', { date: PREP_DAY });
    expect(res.date).toBe(PREP_DAY);
    expect(res.meetings).toHaveLength(1);
    const [m] = res.meetings;
    expect(m).toMatchObject({ title: 'Weekly sync', start: at(15), end: at(16), note_id: s.own, attendees: ['Ada L.'], people: [{ id: s.ada, title: 'Ada Lovelace' }] });
    expect(m.earlier_meetings.map((x: { id: string }) => x.id)).toEqual([s.weekly, s.kickoff]);
    expect(m.last_time).toEqual({ note_id: s.weekly, title: 'Weekly sync', date: '2026-10-12', summary: 'Ship on Friday. Ada writes the release notes.', decisions: ['Pricing: Tiered'] });
    expect(m.open_todos.map((t: { text: string }) => t.text).sort()).toEqual(['Draft the release notes', 'Send Ada the slides']);
    expect(m.notes).toEqual([{ id: s.roadmap, title: 'Roadmap' }]);
    expect(JSON.stringify(res)).not.toContain('@example.com');
  });

  it('get_meeting_prep: a day without meetings has none; a malformed date is refused', async () => {
    const { tool } = await makeMcpDeps();
    expect(await tool('get_meeting_prep', {})).toEqual({ date: todayIso(), meetings: [] });
    expect(await tool('get_meeting_prep', { date: 'tomorrow' })).toMatchObject({ isError: true });
  });

  it('get_writing_guide serves the guide, and the server instructions point to it within the client limit', async () => {
    const { tool } = await makeMcpDeps();
    const { guide } = await tool('get_writing_guide');
    expect(guide).toContain('governing thought');
    expect(SERVER_INSTRUCTIONS).toContain('get_writing_guide');
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(2048); // Claude Code truncates instructions at 2,048 chars
  });
});

