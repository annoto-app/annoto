import { describe, expect, it } from 'vitest';
import { accountOf, baseSource, doubles, sourceFor } from '../feed/source';
import type { RefreshStatus } from '../feed/types';
import { accountName, canSignInAgain, overall } from './accounts';
import { testAccount } from './testAccount';

describe('accountName', () => {
  it('says the provider and who; a command has nobody', () => {
    expect(accountName(testAccount())).toBe('Claude · maya@example.com');
    expect(accountName(testAccount({ provider: 'command', email: null }))).toBe('Your command');
  });
});

describe('overall', () => {
  const run = (state: RefreshStatus['state'], at: string, error: string | null = null): RefreshStatus => ({ state, at, error });

  it('is reading while any reads, failed when any failed, else the last good one', () => {
    const ok = run('ok', '2026-12-01T09:00:00Z');
    const older = run('ok', '2026-12-01T08:00:00Z');
    const failed = run('error', '2026-12-01T07:00:00Z', 'signed out');
    expect(overall({})).toEqual({ state: 'idle', at: null, error: null });
    expect(overall({ a: older, b: ok })).toBe(ok);
    expect(overall({ a: ok, b: failed })).toEqual({ ...failed, account: 'b' });
    expect(overall({ a: ok, b: failed, c: run('running', '2026-12-01T06:00:00Z') }).state).toBe('running');
  });
});

describe('canSignInAgain', () => {
  it('goes by what the runner says', () => {
    expect(canSignInAgain('Signed out: sign in again')).toBe(true);
    expect([canSignInAgain('Timed out after 5 min'), canSignInAgain(null)]).toEqual([false, false]);
  });
});

describe('doubles', () => {
  const sync = (source: string, account: string | null, lastSyncedAt = '2026-12-01T09:00:00Z') => ({ source, account, lastSyncedAt });

  it('one mailbox read by two accounts is listed once, an account’s own rows first', () => {
    const twice = [sync('gmail', 'Maya@example.com'), sync('gmail@b2', 'maya@example.com'), sync('gmail@a1', 'maya@example.com', '2026-12-01T08:00:00Z')];
    expect([...doubles(twice)].sort()).toEqual(['gmail', 'gmail@b2']);
    expect([...doubles([...twice].reverse())].sort()).toEqual(['gmail', 'gmail@b2']);
  });

  it('two mailboxes, two sources of one name, and places with no name all stay', () => {
    expect(doubles([sync('gmail', 'maya@example.com'), sync('gmail@b2', 'maya@harbor.example'), sync('slack', 'Harbor'), sync('clickup@b2', 'Harbor'), sync('linear', null), sync('linear@b2', null)]).size).toBe(0);
  });

  it('a copy nobody keeps up any more gives way', () => {
    expect([...doubles([sync('gmail', 'maya@example.com'), sync('gmail@b2', 'maya@example.com', '2026-11-20T09:00:00Z')])]).toEqual(['gmail@b2']);
  });
});

describe('sources of an account', () => {
  it('keep plain names for the first account and for an AI connected by hand; the others carry the account', () => {
    expect([sourceFor('gmail', null), sourceFor('gmail', 'main'), sourceFor('gmail', 'b2')]).toEqual(['gmail', 'gmail', 'gmail@b2']);
    expect([baseSource('gmail@b2'), baseSource('gmail')]).toEqual(['gmail', 'gmail']);
    expect([accountOf('gmail@b2'), accountOf('gmail')]).toEqual(['b2', 'main']);
  });
});
