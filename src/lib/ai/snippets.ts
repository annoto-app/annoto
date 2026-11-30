/** Ready-to-paste MCP client configs and the Claude Code refresh preset (spec 2026-10-18 §6.6). */

/** Pinned: the bridge runs with the person's token, so no floating `latest`. */
const MCP_REMOTE = 'mcp-remote@0.15.1';

const REFRESH_PROMPT = 'Refresh the Annoto home feed now: call home_get_items, follow its rules, then call home_set_items once per source.';

/** Minutes between automatic refreshes while Annoto is open: a full run reads three sources and takes minutes. */
export const DEFAULT_REFRESH_INTERVAL_MIN = 60;

/**
 * Tools the unattended refresh may use: the deferred-tool loader, Annoto's feed tools
 * (server `annoto_feed`, the feed-only token from $ANNOTO_MCP_CONFIG) plus read-only tools
 * of claude.ai's hosted Slack, Gmail and ClickUp connectors. Nothing that sends, replies
 * or edits. Other connectors: edit the command in the panel.
 */
export const CLAUDE_REFRESH_ALLOWED_TOOLS = [
  'ToolSearch',
  'mcp__annoto_feed__home_get_items',
  'mcp__annoto_feed__home_set_items',
  'mcp__claude_ai_Slack__slack_search_public_and_private',
  'mcp__claude_ai_Slack__slack_read_thread',
  'mcp__claude_ai_Slack__slack_read_channel',
  'mcp__claude_ai_Slack__slack_read_user_profile',
  'mcp__claude_ai_Gmail__search_threads',
  'mcp__claude_ai_Gmail__get_thread',
  'mcp__claude_ai_Gmail__get_message',
  'mcp__claude_ai_ClickUp__clickup_filter_tasks',
  'mcp__claude_ai_ClickUp__clickup_get_task',
  'mcp__claude_ai_ClickUp__clickup_search',
  'mcp__claude_ai_ClickUp__clickup_find_member_by_name',
  'mcp__claude_ai_ClickUp__clickup_resolve_assignees',
  'mcp__claude_ai_ClickUp__clickup_get_task_comments',
  'mcp__claude_ai_ClickUp__clickup_get_threaded_comments',
];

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

export function currentPlatform(): 'unix' | 'windows' {
  return navigator.userAgent.includes('Windows') ? 'windows' : 'unix';
}

/**
 * The "Use Claude Code" refresh command. The run reads attacker-reachable text (Slack,
 * email), so it is confined: the only built-in tool is ToolSearch (no files, no shell),
 * nothing outside the allowlist and no prompting (`dontAsk`), and never the person's own
 * full-token `annoto` server. Annoto sets ANNOTO_MCP_CONFIG (feed token only) and runs it
 * from an empty folder. `claudePath` is the detected binary, since a Finder-launched app
 * may not have it on PATH.
 *
 * Light by design: with ToolSearch the person's other connectors stay deferred instead of
 * being sent on every call (measured 316k → 45k tokens of context), and Sonnet instead of
 * the session default. `--strict-mcp-config` and `--setting-sources` would be lighter
 * still but drop the claude.ai connectors entirely.
 */
export function refreshPreset(platform: 'unix' | 'windows', claudePath: string | null = null): string {
  const config = platform === 'windows' ? '%ANNOTO_MCP_CONFIG%' : '$ANNOTO_MCP_CONFIG';
  const bin = claudePath ? `"${claudePath}"` : 'claude';
  return `${bin} -p "${REFRESH_PROMPT}" --mcp-config "${config}" --model sonnet --tools "ToolSearch" --permission-mode dontAsk`
    + ` --allowedTools "${CLAUDE_REFRESH_ALLOWED_TOOLS.join(' ')}" --disallowedTools "mcp__annoto"`;
}

/**
 * A saved command that is an earlier version of the Claude Code preset, rewritten to the
 * current one (keeping its binary); null when it is not one of ours, is already current,
 * or allows tools the preset never had (the person edited it).
 */
export function upgradedPreset(saved: string, platform: 'unix' | 'windows'): string | null {
  if (!saved.includes(`-p "${REFRESH_PROMPT}"`) || !saved.includes('--disallowedTools "mcp__annoto"')) return null;
  const allowed = /--allowedTools "([^"]*)"/.exec(saved)?.[1].split(/\s+/).filter(Boolean) ?? [];
  if (allowed.some((t) => !CLAUDE_REFRESH_ALLOWED_TOOLS.includes(t))) return null;
  const bin = /^\s*"([^"]+)"/.exec(saved)?.[1] ?? null;
  const current = refreshPreset(platform, bin);
  return current === saved.trim() ? null : current;
}
