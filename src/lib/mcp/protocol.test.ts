import { describe, it, expect } from 'vitest';
import { handleMcpMessage } from './protocol';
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

  it('exposes refresh_home via prompts/get with the rules text', async () => {
    const { rpc } = await makeMcpDeps();
    expect((await rpc('prompts/list', {}, 'feed')).result.prompts).toEqual([expect.objectContaining({ name: 'refresh_home' })]);
    const got = await rpc('prompts/get', { name: 'refresh_home' }, 'feed');
    expect(got.result.messages).toEqual([{ role: 'user', content: { type: 'text', text: REFRESH_HOME_RULES } }]);
  });
});
