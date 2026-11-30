import { describe, it, expect } from 'vitest';
import { CLAUDE_REFRESH_ALLOWED_TOOLS, mcpSnippets, refreshPreset, upgradedPreset } from './snippets';
import { aiName } from '../feed/syncLabel';

const URL = 'http://127.0.0.1:47821/mcp';

describe('mcpSnippets', () => {
  it('builds the Claude Code snippet with endpoint and bearer token', () => {
    expect(mcpSnippets(URL, 'tok').claudeCode).toBe(`claude mcp add --scope user --transport http annoto ${URL} --header "Authorization: Bearer tok"`);
  });

  it('gives Claude Desktop a pinned mcp-remote bridge with the token in an env var', () => {
    const cfg = JSON.parse(mcpSnippets(URL, 'tok').claudeDesktop);
    expect(cfg.mcpServers.annoto).toEqual({
      command: 'npx',
      args: ['-y', 'mcp-remote@0.15.1', URL, '--header', 'Authorization:${AUTH_HEADER}'],
      env: { AUTH_HEADER: 'Bearer tok' },
    });
  });

  it('gives other clients a plain HTTP server entry', () => {
    expect(JSON.parse(mcpSnippets(URL, 'tok').generic)).toEqual({ mcpServers: { annoto: { type: 'http', url: URL, headers: { Authorization: 'Bearer tok' } } } });
  });
});

describe('refreshPreset', () => {
  it('uses $ANNOTO_MCP_CONFIG on unix and %ANNOTO_MCP_CONFIG% on windows and lists every allowed tool', () => {
    const unix = refreshPreset('unix');
    const win = refreshPreset('windows');
    expect(unix).toMatch(/^claude -p ".+" --mcp-config "\$ANNOTO_MCP_CONFIG"/);
    expect(win).toContain('--mcp-config "%ANNOTO_MCP_CONFIG%"');
    for (const tool of CLAUDE_REFRESH_ALLOWED_TOOLS) expect(unix).toContain(tool);
  });

  it('confines the unattended run: only the tool loader built in, no prompts, and never the full-token server', () => {
    const cmd = refreshPreset('unix');
    expect(cmd).toContain('--tools "ToolSearch"');
    expect(cmd).toContain('--permission-mode dontAsk');
    expect(cmd).toContain('--disallowedTools "mcp__annoto"');
  });

  it('runs light: Sonnet, connector tools loaded on demand, no dollar cap (seat users pay no per-call price)', () => {
    const cmd = refreshPreset('unix');
    expect(cmd).toContain('--model sonnet');
    expect(cmd).not.toContain('--max-budget-usd');
    expect(CLAUDE_REFRESH_ALLOWED_TOOLS).toContain('ToolSearch');
  });

  it('allows reading ClickUp comments to see mentions', () => {
    expect(CLAUDE_REFRESH_ALLOWED_TOOLS).toEqual(expect.arrayContaining([
      'mcp__claude_ai_ClickUp__clickup_get_task_comments',
      'mcp__claude_ai_ClickUp__clickup_get_threaded_comments',
    ]));
  });

  it('allows the lookups a real run needed', () => {
    expect(CLAUDE_REFRESH_ALLOWED_TOOLS).toEqual(expect.arrayContaining([
      'mcp__claude_ai_ClickUp__clickup_resolve_assignees',
      'mcp__claude_ai_Gmail__get_message',
    ]));
  });

  it('uses the detected absolute path of claude when known, and still reads as Claude Code', () => {
    const cmd = refreshPreset('unix', '/Users/me/.local/bin/claude');
    expect(cmd).toMatch(/^"\/Users\/me\/\.local\/bin\/claude" -p /);
    expect(aiName(cmd)).toBe('Claude Code');
    expect(aiName(refreshPreset('windows', 'C:\\Users\\me\\.local\\bin\\claude.exe'))).toBe('Claude Code');
  });

  it('allows only feed tools from Annoto (own server name) and read-only source tools', () => {
    expect(CLAUDE_REFRESH_ALLOWED_TOOLS.filter((t) => t.includes('annoto'))).toEqual(['mcp__annoto_feed__home_get_items', 'mcp__annoto_feed__home_set_items']);
    expect(CLAUDE_REFRESH_ALLOWED_TOOLS.some((t) => /send|reply|create|update|delete|draft/i.test(t))).toBe(false);
  });
});

describe('upgradedPreset', () => {
  const BIN = '/Users/me/.local/bin/claude';
  const PROMPT = 'Refresh the Annoto home feed now: call home_get_items, follow its rules, then call home_set_items once per source.';
  const v1 = `"${BIN}" -p "${PROMPT}" --mcp-config "$ANNOTO_MCP_CONFIG" --tools "" --permission-mode dontAsk --allowedTools "mcp__annoto_feed__home_get_items mcp__annoto_feed__home_set_items mcp__claude_ai_Slack__slack_read_thread" --disallowedTools "mcp__annoto"`;

  it('rewrites an earlier Claude Code preset to the current one, keeping its binary', () => {
    expect(upgradedPreset(v1, 'unix')).toBe(refreshPreset('unix', BIN));
    expect(upgradedPreset(v1.replace(`"${BIN}"`, 'claude'), 'unix')).toBe(refreshPreset('unix', null));
  });

  it('leaves the current preset, a hand-written command, or a preset with extra tools alone', () => {
    expect(upgradedPreset(refreshPreset('unix', BIN), 'unix')).toBeNull();
    expect(upgradedPreset('codex exec "refresh"', 'unix')).toBeNull();
    expect(upgradedPreset('', 'unix')).toBeNull();
    expect(upgradedPreset(v1.replace('slack_read_thread', 'slack_read_thread mcp__my_tool'), 'unix')).toBeNull();
  });
});

