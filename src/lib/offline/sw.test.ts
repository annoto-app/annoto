import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { offlineWorker } from '../../../vite.offline';

const ORIGIN = 'https://notes.example.com';
type Handler = (event: Record<string, unknown>) => void;

/** The worker as a browser would run it, over a server that the test plays. */
function start(server: (request: { url: string }) => Promise<unknown>, kept: Record<string, string> = { '/': 'kept page', '/assets/a.js': 'kept file' }) {
  const handlers = new Map<string, Handler>();
  const unregister = vi.fn(async () => true);
  const deleted: string[] = [];
  const added: string[] = [];
  const self = {
    addEventListener: (name: string, handler: Handler) => handlers.set(name, handler),
    skipWaiting: vi.fn(), clients: { claim: vi.fn(async () => {}) }, location: { origin: ORIGIN }, registration: { unregister },
  };
  const caches = {
    match: async (key: string | { url: string }) => kept[typeof key === 'string' ? key : new URL(key.url).pathname],
    open: async () => ({ addAll: async (files: string[]) => void added.push(...files) }),
    keys: async () => ['annoto-old', 'someone-else'],
    delete: async (name: string) => void deleted.push(name),
  };
  const response = { redirect: (to: string) => ({ redirectTo: to }), error: () => 'browser error page' };
  new Function('self', 'caches', 'fetch', 'Response', offlineWorker(['/assets/a.js'], '<html>'))(self, caches, server, response);
  const ask = (path: string, init: Record<string, string> = {}) => {
    let answer: Promise<unknown> | undefined;
    handlers.get('fetch')!({ request: { url: ORIGIN + path, method: 'GET', mode: 'cors', ...init }, respondWith: (a: Promise<unknown>) => { answer = a; } });
    return answer;
  };
  const run = (name: string) => new Promise((done) => handlers.get(name)!({ waitUntil: (p: Promise<unknown>) => done(p) }));
  return { ask, run, unregister, deleted, added, open: () => ask('/', { mode: 'navigate' }) };
}

describe('Annoto without a connection', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('keeps the page and every file, and drops the version before', async () => {
    const worker = start(async () => ({ status: 200 }));
    await worker.run('install');
    expect(worker.added).toEqual(['/', '/assets/a.js']);
    await worker.run('activate');
    expect(worker.deleted).toEqual(['annoto-old']);
  });

  it("opens the server's page when the server answers: a new version is never held back", async () => {
    const fresh = { status: 200, body: 'new page' };
    expect(await start(async () => fresh).open()).toBe(fresh);
  });

  it('opens the page it kept with no connection, with a server that fails, and with one that stays silent', async () => {
    expect(await start(() => Promise.reject(new TypeError('offline'))).open()).toBe('kept page');
    expect(await start(async () => ({ status: 502 })).open()).toBe('kept page');
    const silent = start(() => new Promise(() => {})).open();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await silent).toBe('kept page');
  });

  it('steps aside when the server asks for the password, so the browser can ask for it', async () => {
    const worker = start(async () => ({ status: 401 }));
    expect(await worker.open()).toEqual({ redirectTo: '/' });
    expect(worker.unregister).toHaveBeenCalled();
  });

  it('gives the files it kept, and leaves sync and other sites alone', async () => {
    const server = vi.fn(async () => 'from the server');
    const worker = start(server);
    expect(await worker.ask('/assets/a.js')).toBe('kept file');
    expect(await worker.ask('/assets/new.js')).toBe('from the server');
    expect(worker.ask('/api/rev')).toBeUndefined();
    expect(worker.ask('/', { method: 'POST' })).toBeUndefined();
    expect(worker.ask('/launcher.html', { mode: 'navigate' })).toBeUndefined();
  });

  it('is another worker for another build, or the browser would keep the old files', () => {
    const one = offlineWorker(['/assets/a.js'], '<html>');
    expect(offlineWorker(['/assets/b.js'], '<html>')).not.toBe(one);
    expect(offlineWorker(['/assets/a.js'], '<html lang="en">')).not.toBe(one);
    expect(one).not.toMatch(/__\w+__/);
  });
});
