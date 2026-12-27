/** Ready-to-paste MCP client configs (spec 2026-10-18 §6.6). */

/** Pinned: the bridge runs with the person's token, so no floating `latest`. */
const MCP_REMOTE = 'mcp-remote@0.15.1';

/** Minutes between automatic refreshes while Annoto is open: a full run reads three sources and takes minutes. */
export const DEFAULT_REFRESH_INTERVAL_MIN = 60;

export function mcpSnippets(endpoint: string, fullToken: string): { claudeCode: string; claudeDesktop: string; generic: string } {
  const claudeDesktop = {
    mcpServers: {
      annoto: {
        command: 'npx',
        // No spaces around ':' and the token in env: mcp-remote's documented form for Claude Desktop.
        args: ['-y', MCP_REMOTE, endpoint, '--header', 'Authorization:${AUTH_HEADER}'],
        env: { AUTH_HEADER: `Bearer ${fullToken}` },
      },
    },
  };
  const generic = { mcpServers: { annoto: { type: 'http', url: endpoint, headers: { Authorization: `Bearer ${fullToken}` } } } };
  return {
    claudeCode: `claude mcp add --scope user --transport http annoto ${endpoint} --header "Authorization: Bearer ${fullToken}"`,
    claudeDesktop: JSON.stringify(claudeDesktop, null, 2),
    generic: JSON.stringify(generic, null, 2),
  };
}
