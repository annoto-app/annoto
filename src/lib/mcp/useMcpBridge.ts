import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { FeedStore } from '../../stores/useFeedStore';
import type { FeedRepo } from '../db/FeedRepo';
import type { CalendarStore } from '../../stores/useCalendarStore';
import { todayIso } from '../date/day';
import { mcpReady, mcpReply } from '../ai/client';
import { handleMcpMessage, type McpScope, type McpSession } from './protocol';

interface McpRequest {
  id: number;
  scope: McpScope;
  account: string | null;
  body: string;
}

/** The payload comes from the Rust endpoint: check the shape before trusting it. */
export function parseMcpRequest(payload: unknown): McpRequest | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (typeof p.id !== 'number' || (p.scope !== 'full' && p.scope !== 'feed') || typeof p.body !== 'string') return null;
  return { id: p.id, scope: p.scope, account: typeof p.account === 'string' ? p.account : null, body: p.body };
}

/** One per Home account, and one for the clients connected by hand: each says its own name. */
const sessions = new Map<string | null, McpSession>();

function sessionOf(account: string | null): McpSession {
  const known = sessions.get(account);
  if (known) return known;
  const made: McpSession = { clientName: null, account };
  sessions.set(account, made);
  return made;
}

/** Answer MCP requests forwarded by the Rust endpoint (`mcp://request` → `mcp_reply`). No-op outside Tauri. */
export function useMcpBridge(workspace: WorkspaceStore, feed: FeedStore, feedRepo: FeedRepo, calendar: CalendarStore): void {
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    const deps = { workspace, feed, feedRepo, calendar, today: todayIso };
    const unlisten = listen<unknown>('mcp://request', async ({ payload }) => {
      const req = parseMcpRequest(payload);
      if (!req) return;
      let body: string | null;
      try {
        body = await handleMcpMessage(req.body, req.scope, deps, sessionOf(req.account));
      } catch (e) {
        // Always answer, or the client waits for the endpoint's 30 s timeout.
        body = JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } });
      }
      await mcpReply(req.id, body);
    });
    // Tell Rust only once the listener exists, so no request is emitted into the void.
    void unlisten.then(() => mcpReady());
    return () => { void unlisten.then((f) => f()); };
  }, [workspace, feed, feedRepo, calendar]);
}
