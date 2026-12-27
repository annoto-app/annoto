import { describe, it, expect } from 'vitest';
import { mcpSnippets } from './snippets';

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
