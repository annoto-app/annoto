import { describe, it, expect, vi } from 'vitest';
import { handleMcpMessage, oneAtATime } from './protocol';
import { REFRESH_HOME_RULES } from './rules';
import { makeMcpDeps } from './testDeps';

describe('handleMcpMessage', () => {
  it('initialize echoes a supported protocol version and records the client name', async () => {
    const { rpc, session } = await makeMcpDeps();
    const res = await rpc('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'Claude Code', version: '2' }, capabilities: {} });
    expect(res.result).toMatchObject({
      protocolVersion: '2025-03-26',
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: 'annoto' },
      instructions: expect.stringContaining('home_get_items'),
    });
    expect(session.clientName).toBe('Claude Code');
  });

  it('answers an unknown protocol version with the latest supported one', async () => {
    const { rpc } = await makeMcpDeps();
    expect((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe('2025-06-18');
  });

  it('answers ping, ignores notifications with null, rejects arrays with -32600, bad JSON with -32700', async () => {
    const { rpc, deps, session } = await makeMcpDeps();
    expect((await rpc('ping')).result).toEqual({});
    expect(await handleMcpMessage(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), 'full', deps, session)).toBeNull();
    expect(JSON.parse((await handleMcpMessage('[]', 'full', deps, session))!).error.code).toBe(-32600);
    expect(JSON.parse((await handleMcpMessage('{oops', 'full', deps, session))!).error.code).toBe(-32700);
  });

  it('returns -32601 for unknown methods and -32602 for unknown tools', async () => {
    const { rpc } = await makeMcpDeps();
    expect((await rpc('resources/list')).error.code).toBe(-32601);
    expect((await rpc('tools/call', { name: 'nope', arguments: {} })).error).toMatchObject({ code: -32602, message: 'Unknown tool: nope' });
  });

  it('feed scope cannot list or call note tools', async () => {
    const { rpc } = await makeMcpDeps();
    const list = await rpc('tools/list', {}, 'feed');
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(['home_get_items', 'home_set_items']);
    const call = await rpc('tools/call', { name: 'search', arguments: { query: 'x' } }, 'feed');
    expect(call.error.code).toBe(-32602);
  });

  it('full scope lists every tool with an input schema', async () => {
    const { rpc } = await makeMcpDeps();
    const tools = (await rpc('tools/list')).result.tools as { name: string; inputSchema: { type: string } }[];
    expect(tools.map((t) => t.name)).toEqual(['home_get_items', 'home_set_items', 'search', 'get_object', 'list_tasks', 'list_promises', 'get_daily', 'add_todo', 'capture_inbox', 'create_object', 'update_object', 'update_task', 'get_meeting_prep', 'get_writing_guide']);
    expect(tools.every((t) => t.inputSchema.type === 'object')).toBe(true);
  });

  it('tells clients which tools only read, and which can replace what the person wrote', async () => {
    const { rpc } = await makeMcpDeps();
    const tools = (await rpc('tools/list')).result.tools as { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
    const named = (hint: 'readOnlyHint' | 'destructiveHint') => tools.filter((t) => t.annotations[hint]).map((t) => t.name);
    expect(named('readOnlyHint')).toEqual(['home_get_items', 'search', 'get_object', 'list_tasks', 'list_promises', 'get_daily', 'get_meeting_prep', 'get_writing_guide']);
    expect(named('destructiveHint')).toEqual(['update_object', 'update_task']);
  });

  it('exposes refresh_home via prompts/get with the rules text', async () => {
    const { rpc } = await makeMcpDeps();
    expect((await rpc('prompts/list', {}, 'feed')).result.prompts).toEqual([expect.objectContaining({ name: 'refresh_home' })]);
    const got = await rpc('prompts/get', { name: 'refresh_home' }, 'feed');
    expect(got.result.messages).toEqual([{ role: 'user', content: { type: 'text', text: REFRESH_HOME_RULES } }]);
  });
});

describe('writes, one at a time', () => {
  it('two to-dos of one note ticked at once are both ticked', async () => {
    const { tool, workspace } = await makeMcpDeps();
    const { task_ids: [a, b] } = await tool('create_object', { type_name: 'Page', title: 'List', blocks: [{ type: 'tasks', items: ['One', 'Two'] }] });
    await Promise.all([a, b].map((id: string) => tool('update_task', { id, state: 'done' })));
    await workspace.getState().loadTasks();
    expect(workspace.getState().tasks.map((t) => t.state)).toEqual(['done', 'done']);
  });

  it('one that failed, or that hangs past its time, does not hold up the next', async () => {
    const inTurn = oneAtATime(5);
    await expect(inTurn(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    void inTurn(() => new Promise(() => {}));
    expect(await inTurn(async () => 2)).toBe(2);
  });

  it('one that waited too long changes nothing, as its client may have given up; reading never waits', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const { tool, workspace } = await makeMcpDeps();
      let release = () => {};
      const create = vi.spyOn(workspace.getState(), 'captureBlock').mockImplementationOnce(() => new Promise<void>((done) => { release = done; }));
      const slow = tool('capture_inbox', { title: 'Slow' });
      const late = tool('capture_inbox', { title: 'Late' });
      expect(await tool('search', { query: 'x' })).toMatchObject({ results: [] });
      await vi.advanceTimersByTimeAsync(25_000);
      release();
      expect(await slow).toEqual({ ok: true });
      expect(await late).toMatchObject({ isError: true, text: expect.stringContaining('changed nothing') });
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
