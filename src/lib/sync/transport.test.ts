// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createFetchTransport, isNetworkError, SyncTimeoutError } from './transport';

let server: Server | null = null;

/** A server on port 0 that answers with `handle`; one that never ends the response holds the request open. */
async function serve(handle: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  server = createServer(handle);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => server?.close(resolve));
  server = null;
});

describe('fetch transport time limits (I3)', () => {
  it('a request the server never answers ends as a timeout, which counts as offline', async () => {
    const base = await serve(() => {}); // holds every request
    const t = createFetchTransport(base, undefined, { requestMs: 50, transferMs: 200 });

    const started = Date.now();
    const error = await t.rev().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SyncTimeoutError);
    expect(isNetworkError(error)).toBe(true);
    expect((error as Error).message).toMatch(/GET \/api\/rev/);
    expect(Date.now() - started).toBeLessThan(2000);
    await expect(t.getVault()).rejects.toBeInstanceOf(SyncTimeoutError);
    await expect(t.row('r1')).rejects.toBeInstanceOf(SyncTimeoutError);
  });

  it('the limit covers the answer too: a page whose body stalls halfway times out', async () => {
    const base = await serve((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"changes": ['); // and nothing more
    });
    const t = createFetchTransport(base, undefined, { requestMs: 50, transferMs: 100 });
    const error = await t.pull(0, 500, false).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SyncTimeoutError);
    expect(isNetworkError(error)).toBe(true);
  });

  it('pushes and pulls get the longer limit', async () => {
    let answer: (() => void) | null = null;
    const base = await serve((_req, res) => {
      answer = () => res.end(JSON.stringify({ results: [], lastRev: 0 }));
    });
    const t = createFetchTransport(base, undefined, { requestMs: 20, transferMs: 5000 });
    const pushed = t.push('d', []);
    await new Promise((resolve) => setTimeout(resolve, 100)); // past the short limit
    answer!();
    expect(await pushed).toEqual({ results: [], lastRev: 0 });
  });

  it('a stop signal aborts the request in flight at once; it is no timeout and no network failure (Lock)', async () => {
    const base = await serve(() => {}); // holds every request
    const t = createFetchTransport(base, undefined, { requestMs: 60_000, transferMs: 60_000 });
    const stop = new AbortController();
    const started = Date.now();
    const pushed = t.push('d', [], stop.signal).catch((e: unknown) => e);
    const pulled = t.pull(0, 10, false, stop.signal).catch((e: unknown) => e);
    await new Promise((resolve) => setTimeout(resolve, 50));
    stop.abort(new Error('stopped'));
    for (const error of [await pushed, await pulled]) {
      expect(error).not.toBeInstanceOf(SyncTimeoutError);
      expect(isNetworkError(error)).toBe(false);
    }
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('a server error is not a network failure', async () => {
    const base = await serve((_req, res) => {
      res.writeHead(500).end('boom');
    });
    const error = await createFetchTransport(base).rev().catch((e: unknown) => e);
    expect(error).toMatchObject({ message: 'Sync GET /api/rev failed: 500 boom' });
    expect(isNetworkError(error)).toBe(false);
    expect(isNetworkError(new TypeError('Load failed'))).toBe(true);
  });
});
