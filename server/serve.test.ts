// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createHash } from 'node:crypto';
import { createAnnotoServer, oldDatabaseWarnings } from './serve.ts';

const PASSWORD = 'correct horse battery staple';
const AUTH = `Basic ${Buffer.from(`me:${PASSWORD}`).toString('base64')}`;
const THEME_SCRIPT = "document.documentElement.dataset.theme = 'dark';";

let dir: string;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'annoto-serve-'));
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'dist', 'index.html'), `<!doctype html><title>Annoto</title><script>${THEME_SCRIPT}</script>`);
  writeFileSync(join(dir, 'dist', 'assets', 'app-abc.js'), 'console.log(1)');
  writeFileSync(join(dir, 'dist', 'icon-180.png'), 'an icon');
  writeFileSync(join(dir, 'dist', 'manifest.json'), '{}');
  writeFileSync(join(dir, 'secret.txt'), 'outside dist');
  server = await createAnnotoServer({ vaultPath: join(dir, 'vault.db'), password: PASSWORD, dist: join(dir, 'dist') });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

describe('self-hosted server', () => {
  it('refuses a short password', async () => {
    await expect(createAnnotoServer({ vaultPath: ':memory:', password: 'short', dist: dir })).rejects.toThrow(/at least 16/);
  });

  it('asks for the password on every path, and rejects a wrong one', async () => {
    const none = await fetch(`${base}/`);
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toMatch(/^Basic/);
    const wrong = await fetch(`${base}/api/rev`, { headers: { Authorization: `Basic ${Buffer.from('me:nope').toString('base64')}` } });
    expect(wrong.status).toBe(401);
  });

  it('serves the app and its fingerprinted assets, nothing outside dist', async () => {
    const page = await fetch(`${base}/`, { headers: { Authorization: AUTH } });
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    // The inline theme script runs (by its hash), nothing else inline does.
    const hash = createHash('sha256').update(THEME_SCRIPT).digest('base64');
    const csp = page.headers.get('content-security-policy') ?? '';
    expect(csp).toContain(`script-src 'self' 'sha256-${hash}'`);
    // sqlite-wasm compiles its WebAssembly: the web build's database cannot start without it (spec §14, P2-R14).
    const scriptSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src ')) ?? '';
    expect(scriptSrc.split(' ')).toContain(`'wasm-unsafe-eval'`);
    expect(scriptSrc.split(' ')).not.toContain(`'unsafe-eval'`);
    const asset = await fetch(`${base}/assets/app-abc.js`, { headers: { Authorization: AUTH } });
    expect(asset.headers.get('cache-control')).toMatch(/immutable/);
    // Plain `..` is collapsed by fetch itself; an encoded slash reaches the server as `..` after decoding.
    const escape = await fetch(`${base}/assets/..%2f..%2fsecret.txt`, { headers: { Authorization: AUTH } });
    expect(escape.status).toBe(404);
    const malformed = await fetch(`${base}/%E0%A4%A`, { headers: { Authorization: AUTH } });
    expect(malformed.status).toBe(404);
  });

  it('there is no SQL endpoint any more', async () => {
    const res = await fetch(`${base}/api/sql`, { method: 'POST', headers: { Authorization: AUTH, 'Content-Type': 'application/json' }, body: '{"mode":"select","sql":"select 1","params":[]}' });
    expect(res.status).toBe(404);
  });

  it('the server keeps no app database, only the vault', async () => {
    await fetch(`${base}/`, { headers: { Authorization: AUTH } });
    await fetch(`${base}/api/rev`, { headers: { Authorization: AUTH } });
    const files = readdirSync(dir).filter((f) => f !== 'dist' && f !== 'secret.txt');
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(f, f).toMatch(/^vault\.db(-wal|-shm)?$/);
  });
});

describe('Annoto on a home screen', () => {
  const page = (headers: Record<string, string>) => fetch(`${base}/`, { headers });
  /** What a browser sends back after a page set this cookie. */
  const kept = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];

  it('gives its icon and name without the password, and nothing else', async () => {
    expect((await fetch(`${base}/icon-180.png`)).status).toBe(200);
    expect((await fetch(`${base}/manifest.json`)).headers.get('content-type')).toBe('application/json');
    for (const path of ['/', '/index.html', '/assets/app-abc.js', '/api/rev', '/icon-180.png/..', '/icon-180.png%2f..%2findex.html', '//icon-180.png']) {
      expect((await fetch(base + path)).status, path).toBe(401);
    }
    expect((await fetch(`${base}/icon-180.png`, { method: 'POST' })).status).toBe(401);
  });

  it('a page opened with the password keeps this browser signed in, for the page and for the vault', async () => {
    const first = await page({ Authorization: AUTH });
    const cookie = first.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^__Host-annoto=\d+\.[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
    expect(first.headers.get('cache-control')).toBe('private, no-cache'); // no proxy keeps it for someone else
    const again = await page({ Cookie: `other=1; ${kept(first)}` });
    expect(again.status).toBe(200);
    expect(kept(again)).toMatch(/^__Host-annoto=\d+\./); // the year starts again
    expect((await fetch(`${base}/api/rev`, { headers: { Cookie: kept(first) } })).status).toBe(200);
  });

  it('only a page sets it, and only after the right password', async () => {
    expect((await fetch(`${base}/api/rev`, { headers: { Authorization: AUTH } })).headers.get('set-cookie')).toBeNull();
    expect((await page({})).headers.get('set-cookie')).toBeNull();
    expect((await page({ Authorization: `Basic ${Buffer.from('me:nope').toString('base64')}` })).headers.get('set-cookie')).toBeNull();
  });

  it('refuses a made-up one, one made to last longer, one that ran out, and one from before the password changed', async () => {
    const old = kept(await page({ Authorization: AUTH }));
    const [until, signature] = old.split('=')[1].split('.');
    for (const value of ['', 'x', '.', `.${signature}`, `${Number(until) + 1}.${signature}`, until, PASSWORD]) {
      expect((await page({ Cookie: `__Host-annoto=${value}` })).status, value).toBe(401);
    }
    vi.spyOn(Date, 'now').mockReturnValue(Number(until) + 1);
    expect((await page({ Cookie: old })).status).toBe(401);
    vi.restoreAllMocks();
    const renewed = await createAnnotoServer({ vaultPath: ':memory:', password: `${PASSWORD} 2`, dist: join(dir, 'dist') });
    await new Promise<void>((r) => renewed.listen(0, '127.0.0.1', r));
    const res = await fetch(`http://127.0.0.1:${(renewed.address() as AddressInfo).port}/`, { headers: { Cookie: old } });
    expect(res.status).toBe(401);
    await new Promise((r) => renewed.close(r));
  });

  it('signing out takes it back', async () => {
    const cookie = kept(await page({ Authorization: AUTH }));
    const out = await fetch(`${base}/api/sign-in`, { method: 'DELETE', headers: { Cookie: cookie } });
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie')).toBe('__Host-annoto=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');
    expect((await fetch(`${base}/api/sign-in`, { headers: { Cookie: cookie } })).status).toBe(405);
  });
});

describe('the earlier server\'s plaintext database (I5)', () => {
  /** A deployment's directories: the working directory, and the vault's directory inside it. */
  function deployment() {
    const root = mkdtempSync(join(tmpdir(), 'annoto-upgrade-'));
    mkdirSync(join(root, 'srv'));
    return { root, vaultPath: join(root, 'srv', 'vault.db'), done: () => rmSync(root, { recursive: true, force: true }) };
  }

  it('says nothing on a clean deployment', () => {
    const d = deployment();
    expect(oldDatabaseWarnings({ env: {}, vaultPath: d.vaultPath, cwd: d.root })).toEqual([]);
    d.done();
  });

  it('names an annoto.db beside the vault or in the working directory, and what to do with it', () => {
    const d = deployment();
    writeFileSync(join(d.root, 'srv', 'annoto.db'), '');
    writeFileSync(join(d.root, 'annoto.db'), '');
    const warnings = oldDatabaseWarnings({ env: {}, vaultPath: 'srv/vault.db', cwd: d.root });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(join(d.root, 'srv', 'annoto.db'));
    expect(warnings[1]).toContain(join(d.root, 'annoto.db'));
    for (const w of warnings) {
      expect(w).toMatch(/plaintext/);
      expect(w).toMatch(/stop the old server/);
      expect(w).toMatch(/annoto\.db-wal and annoto\.db-shm/);
    }
    d.done();
  });

  it('warns when ANNOTO_DB is still set, whether or not its file is there', () => {
    const d = deployment();
    expect(oldDatabaseWarnings({ env: { ANNOTO_DB: 'old/notes.db' }, vaultPath: d.vaultPath, cwd: d.root })).toEqual([
      expect.stringMatching(/ANNOTO_DB is set.*no longer keeps an app database/),
    ]);
    writeFileSync(join(d.root, 'notes.db'), '');
    const found = oldDatabaseWarnings({ env: { ANNOTO_DB: 'notes.db' }, vaultPath: d.vaultPath, cwd: d.root });
    expect(found).toEqual([expect.stringMatching(/ANNOTO_DB is set/), expect.stringContaining(join(d.root, 'notes.db'))]);
    expect(found[1]).toMatch(/notes\.db-wal and notes\.db-shm/);
    d.done();
  });
});

describe('vault routes', () => {
  const call = (path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}) =>
    fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: { ...(init.auth === false ? {} : { Authorization: AUTH }), ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  const ring = (wrappedDk: string) => ({ vaultId: 'v', kdf: { alg: 'argon2id', memoryKiB: 64, iterations: 1, parallelism: 1 }, salt: 's', wrappedDk, wrappedDkRecovery: 'r' });

  it('vault routes need the login', async () => {
    expect((await call('/api/push', { method: 'POST', body: { device: 'd', changes: [] }, auth: false })).status).toBe(401);
    for (const p of ['/api/vault', '/api/pull', '/api/rev', '/api/row/x']) expect((await call(p, { auth: false })).status).toBe(401);
  });

  it('without a vault, rev names none and a push is refused (I1, P2-R24)', async () => {
    expect(await (await call('/api/rev')).json()).toEqual({ rev: 0, vaultId: null });
    const refused = await call('/api/push', { method: 'POST', body: { device: 'd1', changes: [{ rowId: 'r0', baseRev: 0, ciphertext: 'AAEC', blob: false }] } });
    expect(refused.status).toBe(409);
    expect(await (await call('/api/pull?since=0')).json()).toMatchObject({ changes: [] });
  });

  it('creates the keyring once and rewraps it from the current value', async () => {
    // No vault yet is no error (P2-R23): 204 with no body.
    const none = await call('/api/vault');
    expect(none.status).toBe(204);
    expect(await none.text()).toBe('');
    expect((await call('/api/vault', { method: 'PUT', body: { vaultId: 'v' } })).status).toBe(400);
    expect((await call('/api/vault', { method: 'PUT', body: ring('w1') })).status).toBe(201);
    expect((await call('/api/vault', { method: 'PUT', body: ring('w9') })).status).toBe(409);
    expect(await (await call('/api/vault')).json()).toEqual(ring('w1'));
    expect((await call('/api/vault/rewrap', { method: 'POST', body: { expectedWrappedDk: 'bad', keyring: ring('w2') } })).status).toBe(409);
    expect((await call('/api/vault/rewrap', { method: 'POST', body: { expectedWrappedDk: 'w1', keyring: ring('w2') } })).status).toBe(200);
    expect((await call('/api/vault/rewrap', { method: 'POST', body: { keyring: ring('w3') } })).status).toBe(400);
  });

  it('push and pull round-trip over HTTP', async () => {
    const pushed = await call('/api/push', { method: 'POST', body: { device: 'd1', changes: [{ rowId: 'r1', baseRev: 0, ciphertext: 'AAEC', blob: false }] } });
    expect(pushed.status).toBe(200);
    expect(await pushed.json()).toEqual({ results: [{ rowId: 'r1', status: 'ok', rev: 1 }], lastRev: 1 });
    const pulled = await (await call('/api/pull?since=0&limit=10&blobs=1')).json();
    expect(pulled).toEqual({ changes: [{ rev: 1, rowId: 'r1', ciphertext: 'AAEC', blob: false, device: 'd1' }], lastRev: 1, more: false });
    // The revision comes with the vault's id, so a browser sees a vault replaced under it (P2-R24).
    expect(await (await call('/api/rev')).json()).toEqual({ rev: 1, vaultId: 'v' });
    expect(await (await call('/api/row/r1')).json()).toMatchObject({ rowId: 'r1', rev: 1 });
    // A row the vault does not hold is no error (P2-R23, M8): 204 with no body, so the console stays quiet.
    const missing = await call('/api/row/missing');
    expect(missing.status).toBe(204);
    expect(await missing.text()).toBe('');
  });

  it('a ~12 MB ciphertext is accepted and pulled back byte-identical', async () => {
    const big = Buffer.alloc(12 * 1024 * 1024, 9).toString('base64');
    const pushed = await call('/api/push', { method: 'POST', body: { device: 'd2', changes: [{ rowId: 'big', baseRev: 0, ciphertext: big, blob: true }] } });
    expect(pushed.status).toBe(200);
    expect(((await pushed.json()) as { results: { status: string }[] }).results[0].status).toBe('ok');
    const row = (await (await call('/api/row/big')).json()) as { ciphertext: string };
    expect(row.ciphertext === big).toBe(true);
    const nonBase64 = await call('/api/push', { method: 'POST', body: { device: 'd2', changes: [{ rowId: 'x', baseRev: 0, ciphertext: `${big.slice(0, 8)}!`, blob: true }] } });
    expect(nonBase64.status).toBe(400);
  });

  it('rev?after=N answers at once when the vault is past N, else waits for the next change (long poll)', async () => {
    const { rev } = (await (await call('/api/rev')).json()) as { rev: number };
    expect(await (await call(`/api/rev?after=${rev - 1}`)).json()).toMatchObject({ rev });

    const started = Date.now();
    const waiting = call(`/api/rev?after=${rev}`).then((r) => r.json() as Promise<{ rev: number }>);
    await new Promise((r) => setTimeout(r, 150));
    await call('/api/push', { method: 'POST', body: { device: 'd2', changes: [{ rowId: 'r-long', baseRev: 0, ciphertext: 'AAEC', blob: false }] } });
    expect((await waiting).rev).toBe(rev + 1);
    expect(Date.now() - started).toBeLessThan(2000);
    expect((await call('/api/rev?after=x')).status).toBe(400);
  });

  it('a long poll with nothing new answers the same revision after its wait', async () => {
    const { rev } = (await (await call('/api/rev')).json()) as { rev: number };
    const quick = await createAnnotoServer({ vaultPath: join(dir, 'vault.db'), password: PASSWORD, dist: join(dir, 'dist'), revWaitMs: 100 });
    await new Promise<void>((r) => quick.listen(0, '127.0.0.1', r));
    try {
      const url = `http://127.0.0.1:${(quick.address() as AddressInfo).port}/api/rev?after=${rev}`;
      expect(await (await fetch(url, { headers: { Authorization: AUTH } })).json()).toMatchObject({ rev });
    } finally {
      await new Promise((r) => quick.close(r));
    }
  });

  it('a bad push body is a 400', async () => {
    const bad: unknown[] = [
      {}, { device: 'd' }, { device: 1, changes: [] }, { device: 'd', changes: 'x' },
      { device: 'd', changes: [{ rowId: 'r', baseRev: -1, ciphertext: 'AA', blob: false }] },
      { device: 'd', changes: [{ rowId: 'r', baseRev: 0, ciphertext: 'not base64!', blob: false }] },
      { device: 'd', changes: [{ rowId: 'r', baseRev: 0, ciphertext: 'AA', blob: 'no' }] },
      { device: 'd', changes: [null] },
    ];
    for (const body of bad) expect((await call('/api/push', { method: 'POST', body })).status).toBe(400);
    const notJson = await fetch(`${base}/api/push`, { method: 'POST', headers: { Authorization: AUTH, 'Content-Type': 'application/json' }, body: '{nope' });
    expect(notJson.status).toBe(400);
    const wrongType = await fetch(`${base}/api/push`, { method: 'POST', headers: { Authorization: AUTH, 'Content-Type': 'text/plain' }, body: '{}' });
    expect(wrongType.status).toBe(415);
    expect((await call('/api/pull?since=abc')).status).toBe(400);
  });

  it('erases the vault named in the body, waking long polls; another name, a bad body or GET is refused', async () => {
    expect((await call('/api/vault/erase', { method: 'POST', body: { vaultId: 'v' }, auth: false })).status).toBe(401);
    expect((await call('/api/vault/erase')).status).toBe(405);
    expect((await call('/api/vault/erase', { method: 'POST', body: {} })).status).toBe(400);
    expect((await call('/api/vault/erase', { method: 'POST', body: { vaultId: 'not this one' } })).status).toBe(409);

    const { rev } = (await (await call('/api/rev')).json()) as { rev: number };
    const waiting = call(`/api/rev?after=${rev}`).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 100));
    expect((await call('/api/vault/erase', { method: 'POST', body: { vaultId: 'v' } })).status).toBe(204);
    expect(await waiting).toEqual({ rev: 0, vaultId: null });
    expect((await call('/api/vault')).status).toBe(204);
    expect((await call('/api/vault/erase', { method: 'POST', body: { vaultId: 'v' } })).status).toBe(409);
  });
});

describe('event log', () => {
  it('logs one line per vault event and per wrong password, never the request content', async () => {
    const lines: string[] = [];
    const logged = await createAnnotoServer({ vaultPath: join(dir, 'events.db'), password: PASSWORD, dist: join(dir, 'dist'), log: (l) => lines.push(l) });
    await new Promise<void>((r) => logged.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(logged.address() as AddressInfo).port}`;
    const call = (path: string, method: string, body?: unknown, auth = AUTH) =>
      fetch(url + path, { method, headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const ring = (wrappedDk: string) => ({ vaultId: 'v9', kdf: { alg: 'argon2id', memoryKiB: 64, iterations: 1, parallelism: 1 }, salt: 's', wrappedDk, wrappedDkRecovery: 'r' });
    try {
      await fetch(`${url}/api/rev`); // a browser's first request carries no password: no line
      // A device with an old password polls: one line a minute, not one per request.
      for (let i = 0; i < 3; i++) await call('/api/rev', 'GET', undefined, `Basic ${Buffer.from('me:wrong').toString('base64')}`);
      await call('/api/vault', 'PUT', ring('w1'));
      await call('/api/vault', 'PUT', ring('w2'));
      await call('/api/vault/rewrap', 'POST', { expectedWrappedDk: 'w1', keyring: ring('w3') });
      await call('/api/push', 'POST', { device: 'd1', changes: [{ rowId: 'r1', baseRev: 0, ciphertext: 'AAEC', blob: false }] });
      await call('/api/vault/erase', 'POST', { vaultId: 'v9' });
    } finally {
      await new Promise((r) => logged.close(r));
    }
    expect(lines).toEqual([
      'Sign-in refused: wrong password',
      'Vault v9 created',
      'Vault v9: a second vault was refused (one exists)',
      'Vault v9: passphrase changed',
      'Vault v9 erased',
    ]);
  });
});
