import { describe, it, expect } from 'vitest';
import { shortAge, sourceLines, syncLabel } from './syncLabel';

const NOW = new Date('2026-10-18T09:00:00.000Z');
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

describe('syncLabel', () => {
  it('is "never" without any sync', () => {
    expect(syncLabel([], NOW).tone).toBe('never');
  });

  it('reports the newest sync', () => {
    const syncs = [
      { source: 'gmail', lastSyncedAt: minsAgo(9), clientName: 'Cursor', account: null },
      { source: 'slack', lastSyncedAt: minsAgo(4), clientName: 'Claude Code', account: null },
    ];
    expect(syncLabel(syncs, NOW)).toEqual({ tone: 'ok', text: 'Updated 4 min ago' });
  });

  it('says "just now" under a minute', () => {
    expect(syncLabel([{ source: 'slack', lastSyncedAt: minsAgo(4), clientName: null, account: null }], NOW).text).toBe('Updated 4 min ago');
    expect(syncLabel([{ source: 'slack', lastSyncedAt: minsAgo(0.5), clientName: null, account: null }], NOW).text).toBe('Updated just now');
  });

  it('turns stale after twice the interval', () => {
    const at = (m: number) => [{ source: 'slack', lastSyncedAt: minsAgo(m), clientName: null, account: null }];
    expect(syncLabel(at(30), NOW, 15).tone).toBe('ok');
    expect(syncLabel(at(31), NOW, 15)).toEqual({ tone: 'stale', text: 'Not updated for 31 min' });
    expect(syncLabel(at(180), NOW, 15).text).toBe('Not updated for 3 h');
  });

  it('names a source the AI stopped bringing, even while another is fresh', () => {
    const syncs = [
      { source: 'gmail', lastSyncedAt: minsAgo(4), clientName: null, account: 'maya@example.com' },
      { source: 'slack', lastSyncedAt: minsAgo(3 * 24 * 60), clientName: null, account: 'Harbor' },
    ];
    expect(syncLabel(syncs, NOW)).toEqual({ tone: 'stale', text: 'Slack not updated for 3 d' });
    expect(sourceLines(syncs, NOW)).toEqual([
      { source: 'gmail', name: 'Email', account: 'maya@example.com', age: '4 min ago', stale: false },
      { source: 'slack', name: 'Slack', account: 'Harbor', age: '3 d ago', stale: true },
    ]);
  });
});

describe('syncLabel with a run', () => {
  const synced = [{ source: 'slack', lastSyncedAt: minsAgo(10), clientName: 'Claude Code', account: null }];

  it('says a run is in flight, even before the first sync', () => {
    const running = { state: 'running' as const, at: minsAgo(0), error: null };
    expect(syncLabel(synced, NOW, 15, running)).toEqual({ tone: 'running', text: 'Reading… 0:00' });
    expect(syncLabel([], NOW, 15, running).tone).toBe('running');
  });

  it('shows how long the run has been going and which sources it already wrote', () => {
    const running = { state: 'running' as const, at: minsAgo(1.2), error: null, done: ['slack', 'gmail'] };
    expect(syncLabel(synced, NOW, 15, running).text).toBe('Reading… 1:12 · Slack ✓ Email ✓');
    expect(syncLabel(synced, NOW, 15, { ...running, at: minsAgo(12.5), done: [] }).text).toBe('Reading… 12:30');
  });

  it('reports a failed run newer than the last sync', () => {
    const failed = { state: 'error' as const, at: minsAgo(2), error: 'boom' };
    expect(syncLabel(synced, NOW, 15, failed)).toEqual({ tone: 'error', text: 'Last refresh failed' });
    expect(syncLabel([], NOW, 15, failed).tone).toBe('error');
  });

  it('reports the account that failed, however fresh the others are', () => {
    const failed = { state: 'error' as const, at: minsAgo(20), error: 'boom', account: 'b2' };
    expect(syncLabel(synced, NOW, 15, failed).tone).toBe('error');
    expect(syncLabel([...synced, { ...synced[0], source: 'gmail@b2' }], NOW, 15, failed).tone).toBe('ok');
  });

  it('ignores a failure older than the last sync', () => {
    const stale = { state: 'error' as const, at: minsAgo(30), error: 'boom' };
    expect(syncLabel(synced, NOW, 15, stale).tone).toBe('ok');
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
