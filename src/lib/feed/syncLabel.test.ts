import { describe, it, expect } from 'vitest';
import { aiName, shortAge, syncLabel } from './syncLabel';

const NOW = new Date('2026-10-18T09:00:00.000Z');
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

describe('syncLabel', () => {
  it('is "never" without any sync', () => {
    expect(syncLabel([], NOW).tone).toBe('never');
  });

  it('reports the newest sync with its client', () => {
    const syncs = [
      { source: 'gmail', lastSyncedAt: minsAgo(9), clientName: 'Cursor' },
      { source: 'slack', lastSyncedAt: minsAgo(4), clientName: 'Claude Code' },
    ];
    expect(syncLabel(syncs, NOW)).toEqual({ tone: 'ok', text: 'Updated 4 min ago · Claude Code' });
  });

  it('omits the client when unknown and says "just now" under a minute', () => {
    expect(syncLabel([{ source: 'slack', lastSyncedAt: minsAgo(4), clientName: null }], NOW).text).toBe('Updated 4 min ago');
    expect(syncLabel([{ source: 'slack', lastSyncedAt: minsAgo(0.5), clientName: null }], NOW).text).toBe('Updated just now');
  });

  it('turns stale after twice the interval', () => {
    const at = (m: number) => [{ source: 'slack', lastSyncedAt: minsAgo(m), clientName: null }];
    expect(syncLabel(at(30), NOW, 15).tone).toBe('ok');
    expect(syncLabel(at(31), NOW, 15)).toEqual({ tone: 'stale', text: 'Not updated for 31 min' });
    expect(syncLabel(at(180), NOW, 15).text).toBe('Not updated for 3 h');
  });
});

describe('syncLabel with a refresh command', () => {
  const synced = [{ source: 'slack', lastSyncedAt: minsAgo(10), clientName: 'Claude Code' }];

  it('says which AI Annoto is asking while a run is in flight, even before the first sync', () => {
    const running = { state: 'running' as const, at: minsAgo(0), error: null };
    expect(syncLabel(synced, NOW, 15, running)).toEqual({ tone: 'running', text: 'Asking your AI… 0:00' });
    expect(syncLabel([], NOW, 15, running, 'Claude Code')).toEqual({ tone: 'running', text: 'Asking Claude Code… 0:00' });
  });

  it('shows how long the run has been going and which sources it already wrote', () => {
    const running = { state: 'running' as const, at: minsAgo(1.2), error: null, done: ['slack', 'gmail'] };
    expect(syncLabel(synced, NOW, 15, running, 'Claude Code').text).toBe('Asking Claude Code… 1:12 · Slack ✓ Email ✓');
    expect(syncLabel(synced, NOW, 15, { ...running, at: minsAgo(12.5), done: [] }).text).toBe('Asking your AI… 12:30');
  });

  it('reports a failed run newer than the last sync', () => {
    const failed = { state: 'error' as const, at: minsAgo(2), error: 'boom' };
    expect(syncLabel(synced, NOW, 15, failed)).toEqual({ tone: 'error', text: 'Last refresh failed' });
    expect(syncLabel([], NOW, 15, failed).tone).toBe('error');
  });

  it('ignores a failure older than the last sync', () => {
    const stale = { state: 'error' as const, at: minsAgo(30), error: 'boom' };
    expect(syncLabel(synced, NOW, 15, stale).tone).toBe('ok');
  });
});

describe('aiName', () => {
  it('names Claude Code from its command, anything else is "your AI"', () => {
    expect(aiName('claude -p "x" --mcp-config "$ANNOTO_MCP_CONFIG"')).toBe('Claude Code');
    expect(aiName('  /opt/homebrew/bin/claude -p x')).toBe('Claude Code');
    expect(aiName('"/Users/me/.local/bin/claude" -p "x"')).toBe('Claude Code');
    expect(aiName('"C:\\Users\\me\\.local\\bin\\claude.exe" -p "x"')).toBe('Claude Code');
    expect(aiName('"/opt/claude-tools/run" -p x')).toBe('your AI');
    expect(aiName('codex exec "x"')).toBe('your AI');
    expect(aiName('')).toBe('your AI');
  });
});

describe('shortAge', () => {
  it('formats minutes, hours and days compactly', () => {
    expect(shortAge(minsAgo(0.2), NOW)).toBe('now');
    expect(shortAge(minsAgo(5), NOW)).toBe('5m');
    expect(shortAge(minsAgo(125), NOW)).toBe('2h');
    expect(shortAge(minsAgo(60 * 50), NOW)).toBe('2d');
  });
});
