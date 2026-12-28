import { describe, expect, it } from 'vitest';
import { reasonText, syncLine, workspaceLine, type StatusLine } from './statusText';
import type { SyncStatus } from './scheduler';
import { SyncTimeoutError, transportOver } from './transport';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const at = (patch: Partial<SyncStatus>): SyncStatus => ({ state: 'idle', lastSyncAt: null, pending: 0, error: null, ...patch });
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const said = (l: StatusLine) => [l.label, l.more].filter(Boolean).join(' · ');
const line = (patch: Partial<SyncStatus>, online = true) => syncLine(at(patch), NOW, online);

describe('syncLine', () => {
  it.each<[string, Partial<SyncStatus>, boolean, string, StatusLine['tone']]>([
    ['synced', { lastSyncAt: minutesAgo(2) }, true, 'Synced · 2 min ago', 'ok'],
    ['synced a moment ago', { lastSyncAt: minutesAgo(0) }, true, 'Synced · just now', 'ok'],
    ['synced hours ago', { lastSyncAt: minutesAgo(180) }, true, 'Synced · 3 h ago', 'ok'],
    ['not synced yet', {}, true, 'Not synced yet', 'idle'],
    ['syncing', { state: 'syncing' }, true, 'Syncing…', 'busy'],
    ['no network', { state: 'offline', error: 'Failed to fetch' }, false, 'Offline · changes saved here', 'idle'],
    ['a silent server', { state: 'offline', error: 'Failed to fetch' }, true, "Can't reach the server", 'todo'],
    ['a server fault', { state: 'error', error: 'boom' }, true, 'Sync failed', 'todo'],
    ['paused', { state: 'paused' }, true, 'Sync paused', 'idle'],
    ['paused with changes', { state: 'paused', pending: 1 }, true, 'Sync paused · 1 waiting', 'idle'],
    ['an old epoch', { state: 'update-required' }, true, 'Update Annoto to sync', 'todo'],
    ['another vault', { state: 'vault-changed' }, true, 'Sync stopped', 'todo'],
    ['an older copy of the vault', { state: 'vault-behind' }, true, 'Sync stopped', 'todo'],
    ['no vault', { state: 'vault-missing' }, true, 'Sync stopped', 'todo'],
  ])('%s', (_name, status, online, words, tone) => {
    const l = line(status, online);
    expect(said(l)).toBe(words);
    expect(l.tone).toBe(tone);
  });

  it('says why in every state that needs the person', () => {
    for (const state of ['offline', 'error', 'update-required', 'vault-changed', 'vault-missing', 'vault-behind'] as const) {
      expect(line({ state, error: 'boom' }).hint).toBeTruthy();
    }
    expect(line({ state: 'vault-missing' }).hint).toBe('This server has no vault. The notes here are kept.');
  });
});

describe('reasonText', () => {
  /** The error the real transport makes of a server's answer, so a change of its wording shows here. */
  const answered = async (status: number, body = '') => {
    const e = await transportOver(async () => ({ status, body })).rev().catch((x: Error) => x);
    return (e as Error).message;
  };

  it('puts the errors of the transports in words', async () => {
    expect(reasonText(await answered(401, 'Sign in'))).toBe('The server refused the password (401).');
    expect(reasonText(await answered(502, '<html>Bad gateway: network fetch</html>'))).toBe('The server had a problem (502). Annoto keeps trying.');
    expect(reasonText(new SyncTimeoutError('Sync GET /api/rev got no answer within 30 s').message)).toMatch(/took too long/);
    for (const e of ["Sync GET /api/rev: network: can't reach the server", 'Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      expect(reasonText(e)).toMatch(/gave no answer/);
    }
  });

  it('shows anything else as it is', async () => {
    expect(reasonText('no such table: sync_rows')).toBe('no such table: sync_rows');
    expect(reasonText(await answered(413, 'Too large'))).toBe('Sync GET /api/rev failed: 413 Too large');
  });
});

describe('workspaceLine', () => {
  const work = 'Importing notes…';
  it('sync that needs the person comes first, then work that runs, then sync, then where the notes are', () => {
    expect(workspaceLine(line({ state: 'error', error: 'boom' }), work).label).toBe('Sync failed');
    expect(workspaceLine(line({ lastSyncAt: minutesAgo(1) }), work)).toEqual({ tone: 'busy', label: work });
    expect(workspaceLine(line({ state: 'paused' }), null).label).toBe('Sync paused');
    expect(workspaceLine(null, work).label).toBe(work);
    expect(workspaceLine(null, null).label).toBe('On this computer');
  });
});
