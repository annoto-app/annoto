// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createTauriTransport } from './tauriTransport';
import { isNetworkError, SyncTimeoutError } from './transport';

interface Call {
  method: string;
  path: string;
  body: string | null;
  transfer: boolean;
}

/** Answer every sync_request with `reply` and record what was sent. */
function mockServer(reply: (call: Call) => unknown): Call[] {
  const calls: Call[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'sync_request') throw new Error(`unexpected ${cmd}`);
    const call = args as unknown as Call;
    calls.push(call);
    return reply(call);
  });
  return calls;
}

afterEach(() => clearMocks());

describe('Tauri transport', () => {
  it('sends each route with its method, path, body and time limit', async () => {
    const calls = mockServer((c) => {
      if (c.path === '/api/rev') return { status: 200, body: '{"rev":7,"vaultId":"v1"}' };
      if (c.path === '/api/push') return { status: 200, body: '{"results":[],"lastRev":7}' };
      if (c.path.startsWith('/api/pull')) return { status: 200, body: '{"changes":[],"lastRev":7,"more":false}' };
      return { status: 200, body: '' };
    });
    const t = createTauriTransport();

    expect(await t.rev()).toEqual({ rev: 7, vaultId: 'v1' });
    expect(await t.push('dev', [])).toEqual({ results: [], lastRev: 7 });
    expect(await t.pull(3, 50, true)).toEqual({ changes: [], lastRev: 7, more: false });
    await t.rewrap('old', { vaultId: 'v1' } as never);

    expect(calls).toEqual([
      { method: 'GET', path: '/api/rev', body: null, transfer: false },
      { method: 'POST', path: '/api/push', body: '{"device":"dev","changes":[]}', transfer: true },
      { method: 'GET', path: '/api/pull?since=3&limit=50&blobs=1', body: null, transfer: true },
      { method: 'POST', path: '/api/vault/rewrap', body: '{"expectedWrappedDk":"old","keyring":{"vaultId":"v1"}}', transfer: false },
    ]);
  });

  it('a long poll asks for the revision after the one this device saw', async () => {
    const calls = mockServer(() => ({ status: 200, body: '{"rev":8,"vaultId":"v1"}' }));
    expect(await createTauriTransport().watch(7)).toEqual({ rev: 8, vaultId: 'v1' });
    expect(calls).toEqual([{ method: 'GET', path: '/api/rev?after=7', body: null, transfer: false }]);
  });

  it('a 204 is "nothing there"; another status fails with the server text', async () => {
    mockServer((c) => (c.path === '/api/vault' ? { status: 204, body: '' } : { status: 409, body: 'no keyring' }));
    const t = createTauriTransport();
    expect(await t.getVault()).toBeNull();
    const error = await t.push('d', []).catch((e: unknown) => e);
    expect(error).toMatchObject({ message: 'Sync POST /api/push failed: 409 no keyring' });
    expect(isNetworkError(error)).toBe(false);
  });

  it("Rust's network and time-out failures count as offline", async () => {
    mockServer((c) => {
      throw c.path === '/api/rev' ? 'network: can\'t reach the server' : 'timeout: the server did not answer in time';
    });
    const t = createTauriTransport();
    const offline = await t.rev().catch((e: unknown) => e);
    const slow = await t.getVault().catch((e: unknown) => e);
    expect(isNetworkError(offline)).toBe(true);
    expect(slow).toBeInstanceOf(SyncTimeoutError);
    expect(isNetworkError(slow)).toBe(true);
  });

  it('a Rust failure that is not the network is an error, not offline', async () => {
    mockServer(() => {
      throw 'not-configured';
    });
    const error = await createTauriTransport().rev().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(isNetworkError(error)).toBe(false);
  });

  it('a stop signal stops waiting at once; the late answer is dropped', async () => {
    let answer: ((v: unknown) => void) | null = null;
    mockServer(() => new Promise((resolve) => (answer = resolve)));
    const stop = new AbortController();
    const pulled = createTauriTransport().pull(0, 10, true, stop.signal).catch((e: unknown) => e);
    await Promise.resolve();
    stop.abort(new Error('stopped'));
    expect(await pulled).toMatchObject({ message: 'stopped' });
    answer!({ status: 200, body: '{"changes":[],"lastRev":0,"more":false}' });
  });
});
