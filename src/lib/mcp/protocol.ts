import type { FeedRepo } from '../db/FeedRepo';
import type { FeedStore } from '../../stores/useFeedStore';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { CalendarStore } from '../../stores/useCalendarStore';
import { REFRESH_HOME_RULES, SERVER_INSTRUCTIONS } from './rules';
import { TOOLS } from './tools';

/** Which token the request carried (checked by the Rust endpoint). */
export type McpScope = 'full' | 'feed';

// ponytail: last initialize wins; keep a per-session map if two clients interleave.
export interface McpSession {
  clientName: string | null;
  /** The Home account writing (its own token says so), or null for a client the person connected by hand. */
  account?: string | null;
}

export interface McpDeps {
  feed: FeedStore;
  feedRepo: FeedRepo;
  workspace: WorkspaceStore;
  /** Calendars and their cached meetings, for get_meeting_prep. */
  calendar: CalendarStore;
  today(): string;
}

const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26'];
export const SERVER_INFO = { name: 'annoto', version: '0.10.0' };
const PROMPT = { name: 'refresh_home', description: 'Refresh the Annoto Home feed from the chat, email and task tracker you connected.' };

type Id = string | number | null;

const reply = (id: Id, result: unknown) => JSON.stringify({ jsonrpc: '2.0', id, result });
const fail = (id: Id, code: number, message: string) => JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });

function allowed(toolScope: McpScope, scope: McpScope): boolean {
  return toolScope === 'feed' || scope === 'full';
}

/** The endpoint gives a request up after this long (REPLY_TIMEOUT, src-tauri/src/mcp.rs). */
const REPLY_LIMIT_MS = 30_000;
/** A write that waited this long is not begun: the client may be told it failed before it ends, and try again. */
const WAIT_LIMIT_MS = 20_000;

/** Runs each job once the one before it ended, failed or took `limitMs`: one that hangs holds up the others no longer. */
export function oneAtATime(limitMs = REPLY_LIMIT_MS): <T>(job: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (job) => {
    const run = last.then(job);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = last.then(() => new Promise<void>((done) => { timer = setTimeout(done, limitMs); }));
    const ended = run.then(() => undefined, () => undefined).finally(() => clearTimeout(timer));
    last = Promise.race([ended, limit]);
    return run;
  };
}

// A client may tick five to-dos of one note at once: each write must read the note the one before it left.
const writeInTurn = oneAtATime();

async function callTool(id: Id, params: Record<string, unknown>, scope: McpScope, deps: McpDeps, session: McpSession): Promise<string> {
  const tool = TOOLS.find((t) => t.name === params.name && allowed(t.scope, scope));
  if (!tool) return fail(id, -32602, `Unknown tool: ${String(params.name)}`);
  const args = params.arguments && typeof params.arguments === 'object' ? (params.arguments as Record<string, unknown>) : {};
  try {
    const asked = Date.now();
    const result = tool.effect === 'reads' ? await tool.run(args, deps, session) : await writeInTurn(async () => {
      if (Date.now() - asked > WAIT_LIMIT_MS) throw new Error('Annoto was busy and changed nothing. Try again.');
      return tool.run(args, deps, session);
    });
    return reply(id, { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result });
  } catch (e) {
    return reply(id, { content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true });
  }
}

/**
 * One MCP JSON-RPC message in, one response out (`null` = notification or a
 * response to us, answered with HTTP 202). Single messages only.
 */
export async function handleMcpMessage(body: string, scope: McpScope, deps: McpDeps, session: McpSession): Promise<string | null> {
  let msg: unknown;
  try {
    msg = JSON.parse(body);
  } catch {
    return fail(null, -32700, 'Parse error');
  }
  if (Array.isArray(msg)) return fail(null, -32600, 'Batching is not supported');
  if (!msg || typeof msg !== 'object') return fail(null, -32600, 'Invalid request');
  const m = msg as Record<string, unknown>;
  const hasId = 'id' in m;
  const id = (hasId ? m.id : null) as Id;
  if (typeof m.method !== 'string') return hasId && ('result' in m || 'error' in m) ? null : fail(id, -32600, 'Invalid request');
  if (!hasId) return null;
  const params = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>;

  switch (m.method) {
    case 'initialize': {
      const clientInfo = params.clientInfo as { name?: unknown } | undefined;
      session.clientName = typeof clientInfo?.name === 'string' ? clientInfo.name : null;
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return reply(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: {}, prompts: {} },
        serverInfo: SERVER_INFO,
        instructions: SERVER_INSTRUCTIONS,
      });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, {
        tools: TOOLS.filter((t) => allowed(t.scope, scope)).map(({ name, description, inputSchema, effect }) => ({
          name, description, inputSchema,
          // What the tool does to the person's notes, so a client can let it read freely and ask before the rest.
          annotations: { readOnlyHint: effect === 'reads', destructiveHint: effect === 'changes', openWorldHint: false },
        })),
      });
    case 'tools/call':
      return callTool(id, params, scope, deps, session);
    case 'prompts/list':
      return reply(id, { prompts: [PROMPT] });
    case 'prompts/get':
      if (params.name !== PROMPT.name) return fail(id, -32602, `Unknown prompt: ${String(params.name)}`);
      return reply(id, { description: PROMPT.description, messages: [{ role: 'user', content: { type: 'text', text: REFRESH_HOME_RULES } }] });
    default:
      return fail(id, -32601, `Method not found: ${m.method}`);
  }
}
