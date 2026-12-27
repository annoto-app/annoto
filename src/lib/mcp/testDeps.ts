import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { MeaningSearch } from '../../stores/meaningReads';
import { createFeedStore } from '../../stores/useFeedStore';
import { createCalendarStore } from '../../stores/useCalendarStore';
import type { CalendarClient } from '../calendar/client';
import { todayIso } from '../date/day';
import { handleMcpMessage, type McpDeps, type McpScope, type McpSession } from './protocol';

/** Test-only: real stores over an in-memory DB, plus a JSON-RPC helper. */
export async function makeMcpDeps({ meaning }: { meaning?: MeaningSearch } = {}) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const workspace = createWorkspaceStore(repos, pageTypeId, { meaning });
  await workspace.getState().loadObjects();
  await workspace.getState().loadObjectTypes();
  await workspace.getState().loadTasks();
  const feed = createFeedStore(repos.feed, { captureBlock: workspace.getState().captureBlock, loadTasks: workspace.getState().loadTasks, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 15 }) });
  // No calendar links in tests: occurrences go straight into repos.calendar, calendars into the store's state.
  const offline = async (): Promise<never> => { throw new Error('No calendar links in tests'); };
  const client: CalendarClient = { list: async () => [], probe: offline, add: offline, update: offline, remove: offline, fetch: offline };
  const calendar = createCalendarStore(repos.calendar, client, { now: () => new Date() });
  const deps: McpDeps = { feed, feedRepo: repos.feed, workspace, calendar, today: todayIso };
  const session: McpSession = { clientName: null };
  let id = 0;

  async function rpc(method: string, params?: unknown, scope: McpScope = 'full') {
    const raw = await handleMcpMessage(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), scope, deps, session);
    return raw === null ? null : JSON.parse(raw);
  }

  /** Call a tool; resolves to its structured result, `{ isError, text }`, or the JSON-RPC error. */
  async function tool(name: string, args: Record<string, unknown> = {}, scope: McpScope = 'full') {
    const res = await rpc('tools/call', { name, arguments: args }, scope);
    if (res.error) return { rpcError: res.error };
    if (res.result.isError) return { isError: true, text: res.result.content[0].text as string };
    return res.result.structuredContent;
  }

  return { deps, session, rpc, tool, workspace, feed, calendar, repos };
}
