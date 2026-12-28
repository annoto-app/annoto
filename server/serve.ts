// Self-hosted Annoto: the web build plus an end-to-end encrypted sync vault. The server stores ciphertext
// only; the app's database lives in each browser. It never sees a note.
// Run: npm run build && ANNOTO_PASSWORD=… npm run serve. Put TLS in front (Caddy, Tailscale).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { NewerVaultError, openVaultStore, parseCount, parseErase, parseKeyring, parsePush, parseRewrap, type VaultStore } from './vault';
import { MAX_BODY_BYTES, REV_WAIT_MS, type RevInfo } from '../src/lib/sync/protocol';

export interface ServerOptions {
  /** The encrypted sync vault: the one SQLite file the server keeps. */
  vaultPath: string;
  password: string;
  dist: string;
  /** How long `GET /api/rev?after=N` waits for a change (default REV_WAIT_MS); tests pass a short one. */
  revWaitMs?: number;
  /** One line per event worth knowing later (`fly logs`): a vault created, re-keyed or erased, a wrong password. Ids
   *  only, never request content. Default: stdout. */
  log?: (line: string) => void;
}

const MIN_PASSWORD = 16;
/** At most one "wrong password" line this often: a device with an old password polls every few seconds. */
const SIGN_IN_FAILURE_LOG_MS = 60_000;
const PULL_LIMIT = 500;
const PULL_LIMIT_MAX = 2000;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** Same needs as the desktop webview: inline style attributes (editor), blob:/data: for attachments, a worker,
 *  and the theme script inline in index.html — allowed by its hash, read from the build at start. sqlite-wasm
 *  compiles its WebAssembly, which needs 'wasm-unsafe-eval' (it allows no JavaScript eval). */
async function contentSecurityPolicy(root: string): Promise<string> {
  const html = await readFile(resolve(root, 'index.html'), 'utf8').catch(() => '');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return [
    `default-src 'self'`, ['script-src', `'self'`, ...inline, `'wasm-unsafe-eval'`].join(' '), `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`, `media-src 'self' data: blob:`, `font-src 'self' data:`, `worker-src 'self' blob:`,
    `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`,
  ].join('; ');
}

/** What a phone needs to put Annoto on its home screen. It asks for these without the password, and nothing in them
 *  is anyone's: they are the same on every server. */
const PUBLIC_FILES = new Set(['/manifest.json', '/icon-180.png', '/icon-192.png', '/icon-512.png', '/favicon.svg']);

/** Keeps a browser signed in after its password was right once: an app on a home screen would ask at every start.
 *  `Secure` always, as the app itself runs on HTTPS only. Strict: no other site can use it. A browser does give it to
 *  other services on the same host name, on another port: cookies know no ports (SECURITY.md says so). */
const SIGNED_IN_COOKIE = '__Host-annoto';
const SIGNED_IN_SECONDS = 365 * 24 * 60 * 60;
const signedInCookie = (value: string, seconds: number) =>
  `${SIGNED_IN_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;

const sha = (s: string) => createHash('sha256').update(s).digest();

/** What to print at start about the earlier server's database (I5): it kept every note in plaintext, as `ANNOTO_DB`
 *  or `annoto.db` in the working directory, often beside today's vault. This server never opens it; it only looks
 *  for it by name, in the vault's directory and the working directory. */
export function oldDatabaseWarnings({ env, vaultPath, cwd }: { env: Record<string, string | undefined>; vaultPath: string; cwd: string }): string[] {
  const warnings: string[] = [];
  const candidates: string[] = [];
  if (env.ANNOTO_DB) {
    warnings.push('Warning: ANNOTO_DB is set, but this server no longer keeps an app database. Unset it.');
    candidates.push(resolve(cwd, env.ANNOTO_DB));
  }
  candidates.push(join(dirname(resolve(cwd, vaultPath)), 'annoto.db'), join(cwd, 'annoto.db'));
  for (const path of new Set(candidates)) {
    if (!existsSync(path)) continue;
    warnings.push(
      `Warning: ${path} is the earlier server's database. It holds your notes in plaintext, and this server no longer ` +
        'uses it. If notes were written in the browser, stop the old server and copy ' +
        `${basename(path)} together with ${basename(path)}-wal and ${basename(path)}-shm off the server first (keep them for the Mac), then delete all three. See "Upgrading from the earlier server" in the README.`,
    );
  }
  return warnings;
}

export async function createAnnotoServer({ vaultPath, password, dist, revWaitMs = REV_WAIT_MS, log = console.log }: ServerOptions): Promise<Server> {
  if (password.length < MIN_PASSWORD) throw new Error(`ANNOTO_PASSWORD must be at least ${MIN_PASSWORD} characters`);
  const root = resolve(dist);
  const want = sha(password);
  // The cookie's value: until when, signed with a key from the password, so a new password ends them all. Slow to
  // derive, so a copied cookie is no quick way to guess the password.
  const cookieKey = scryptSync(password, 'annoto signed-in cookie', 32);
  const pass = (until: string) => `${until}.${createHmac('sha256', cookieKey).update(until).digest('base64url')}`;
  const csp = await contentSecurityPolicy(root);

  const vault: VaultStore = openVaultStore(vaultPath);
  let signInFailureLoggedAt = -Infinity;
  // Basic auth: the browser asks once and sends it on every same-origin request, fetch included.
  // ponytail: one password, no lockout; the length floor makes guessing it over the network hopeless.
  function signedIn(req: IncomingMessage): boolean {
    const kept = new RegExp(`(?:^|;\\s*)${SIGNED_IN_COOKIE}=([^;]*)`).exec(req.headers.cookie ?? '')?.[1];
    const until = kept?.split('.')[0];
    if (kept && until && timingSafeEqual(sha(kept), sha(pass(until))) && Number(until) > Date.now()) return true;
    const m = /^Basic (.+)$/i.exec(req.headers.authorization ?? '');
    if (!m) return false;
    const pair = Buffer.from(m[1], 'base64').toString('utf8');
    return timingSafeEqual(sha(pair.slice(pair.indexOf(':') + 1)), want);
  }

  /** The JSON body of a POST/PUT, or undefined after answering the error. Never logs or echoes the content. */
  async function jsonBody(req: IncomingMessage, res: ServerResponse): Promise<unknown> {
    if (!req.headers['content-type']?.startsWith('application/json')) return void send(res, 415, 'JSON only');
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY_BYTES) return void send(res, 413, 'Too large');
    const body = await readBody(req);
    if (body === null) return void send(res, 413, 'Too large');
    try {
      return JSON.parse(body);
    } catch {
      return void send(res, 400, 'Bad JSON');
    }
  }

  const json = (res: ServerResponse, status: number, value: unknown) =>
    send(res, status, JSON.stringify(value), { 'Content-Type': 'application/json' });

  // Long polls of /api/rev, woken by every change to the vault: another device then pulls at once, not at its next poll.
  const watchers = new Set<() => void>();
  const changed = () => {
    for (const wake of [...watchers]) wake();
  };
  /** Resolves on the next change, after `ms`, or when the client goes away. */
  function nextChange(res: ServerResponse, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        watchers.delete(done);
        res.off('close', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      watchers.add(done);
      res.on('close', done);
    });
  }
  const revInfo = (): RevInfo => ({ rev: vault.rev(), vaultId: vault.keyring()?.vaultId ?? null });

  /** The sync vault: opaque ciphertext rows and one keyring. Returns false when the path is not a vault route. */
  async function vaultRoute(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const { pathname, searchParams } = url;
    const method = req.method;
    const bad = () => send(res, 400, 'Bad request');
    if (pathname === '/api/vault') {
      if (method === 'GET') {
        // No vault yet is an answer, not an error: 204, so a browser opening a fresh server logs nothing (P2-R23).
        const k = vault.keyring();
        if (k) json(res, 200, k);
        else send(res, 204);
      } else if (method === 'PUT') {
        const body = await jsonBody(req, res);
        if (body === undefined) return true;
        const k = parseKeyring(body);
        if (!k) return bad(), true;
        const created = vault.createKeyring(k);
        send(res, created ? 201 : 409);
        if (created) {
          log(`Vault ${k.vaultId} created`);
          changed();
        } else log(`Vault ${vault.keyring()?.vaultId}: a second vault was refused (one exists)`);
      } else send(res, 405, 'Method not allowed');
    } else if (pathname === '/api/vault/rewrap') {
      if (method !== 'POST') return send(res, 405, 'POST only'), true;
      const body = await jsonBody(req, res);
      if (body === undefined) return true;
      const r = parseRewrap(body);
      if (!r) return bad(), true;
      const rewrapped = vault.rewrap(r.expectedWrappedDk, r.keyring);
      send(res, rewrapped ? 200 : 409);
      if (rewrapped) {
        log(`Vault ${r.keyring.vaultId}: passphrase changed`);
        changed();
      }
    } else if (pathname === '/api/vault/erase') {
      // Asked from a device whose notes cannot join the vault held (Settings › Sync, after a typed confirmation). The
      // id must match: an erase never removes a vault the asking device did not see. The password already allows as
      // much harm (a rewrap or junk pushes), so this widens nothing.
      if (method !== 'POST') return send(res, 405, 'POST only'), true;
      const body = await jsonBody(req, res);
      if (body === undefined) return true;
      const vaultId = parseErase(body);
      if (!vaultId) return bad(), true;
      const erased = vault.erase(vaultId);
      send(res, erased ? 204 : 409);
      if (erased) {
        log(`Vault ${vaultId} erased`);
        changed();
      }
    } else if (pathname === '/api/push') {
      if (method !== 'POST') return send(res, 405, 'POST only'), true;
      const body = await jsonBody(req, res);
      if (body === undefined) return true;
      const p = parsePush(body);
      if (!p) return bad(), true;
      // Rows sealed for no vault would be junk to every device that later joins one (I1, P2-R24).
      if (!vault.keyring()) return send(res, 409, 'No vault'), true;
      const before = vault.rev();
      const pushed = vault.push(p.device, p.changes);
      json(res, 200, pushed);
      if (pushed.lastRev !== before) changed();
    } else if (pathname === '/api/pull') {
      if (method !== 'GET') return send(res, 405, 'GET only'), true;
      const since = parseCount(searchParams.get('since'), 0);
      const limit = parseCount(searchParams.get('limit'), PULL_LIMIT);
      const blobs = searchParams.get('blobs');
      if (since === null || limit === null || limit < 1 || (blobs !== null && blobs !== '0' && blobs !== '1')) return bad(), true;
      json(res, 200, vault.pull(since, Math.min(limit, PULL_LIMIT_MAX), blobs !== '0'));
    } else if (pathname === '/api/rev') {
      if (method !== 'GET') return send(res, 405, 'GET only'), true;
      // With the vault's id: a browser polling this sees its vault replaced or removed (I1, P2-R24). With `after`, a
      // long poll: answered once the vault is past that revision, or after revWaitMs with nothing new.
      const after = searchParams.get('after');
      const wait = after === null ? null : parseCount(after, 0);
      if (after !== null && wait === null) return bad(), true;
      if (wait !== null && revInfo().rev === wait) await nextChange(res, revWaitMs);
      if (!res.destroyed) json(res, 200, revInfo());
    } else if (pathname.startsWith('/api/row/')) {
      if (method !== 'GET') return send(res, 405, 'GET only'), true;
      let rowId: string;
      try {
        rowId = decodeURIComponent(pathname.slice('/api/row/'.length));
      } catch {
        return bad(), true;
      }
      // A row not in the vault (an attachment not pushed yet) is no error either (M8).
      const row = vault.row(rowId);
      if (row) json(res, 200, row);
      else send(res, 204);
    } else return false;
    return true;
  }

  async function file(pathname: string, res: ServerResponse): Promise<void> {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    } catch {
      return send(res, 404, 'Not found');
    }
    const path = resolve(root, '.' + decoded);
    if (!path.startsWith(root + sep)) return send(res, 404, 'Not found');
    let data: Buffer;
    try {
      data = await readFile(path);
    } catch {
      return send(res, 404, 'Not found');
    }
    // Vite fingerprints everything under /assets/; the pages themselves must be revalidated.
    const cache = pathname.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-cache';
    const type = TYPES[extname(path)] ?? 'application/octet-stream';
    // Only a signed-in browser is given a page, and each page opened starts the year again.
    if (type === TYPES['.html']) {
      res.setHeader('Set-Cookie', signedInCookie(pass(String(Date.now() + SIGNED_IN_SECONDS * 1000)), SIGNED_IN_SECONDS));
    }
    return send(res, 200, data, { 'Content-Type': type, 'Cache-Control': cache });
  }

  return createServer(async (req, res) => {
    try {
      res.setHeader('Content-Security-Policy', csp);
      const isRead = req.method === 'GET' || req.method === 'HEAD';
      if (isRead && PUBLIC_FILES.has(req.url ?? '')) return await file(req.url ?? '', res);
      if (!signedIn(req)) {
        // A browser's first request carries no password: only a wrong one is worth a line.
        if (req.headers.authorization && Date.now() - signInFailureLoggedAt >= SIGN_IN_FAILURE_LOG_MS) {
          signInFailureLoggedAt = Date.now();
          log('Sign-in refused: wrong password');
        }
        return send(res, 401, 'Sign in', { 'WWW-Authenticate': 'Basic realm="Annoto", charset="UTF-8"' });
      }
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      if (pathname === '/api/sign-in') {
        // Lock this browser: the next start asks for the password again.
        if (req.method !== 'DELETE') return send(res, 405, 'DELETE only');
        return send(res, 204, undefined, { 'Set-Cookie': signedInCookie('', 0) });
      }
      if (await vaultRoute(req, res, new URL(req.url ?? '/', 'http://localhost'))) return;
      if (pathname.startsWith('/api/')) return send(res, 404, 'Not found'); // no SQL endpoint any more
      if (!isRead) return send(res, 405, 'Method not allowed');
      return await file(pathname, res);
    } catch (e) {
      console.error(e);
      send(res, 500, 'Server error');
    }
  });
}

function send(res: ServerResponse, status: number, body?: string | Buffer, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

if (import.meta.main) {
  const { ANNOTO_PASSWORD = '', ANNOTO_VAULT = 'vault.db', ANNOTO_DIST = 'dist', HOST = '127.0.0.1', PORT = '8787' } = process.env;
  process.umask(0o077); // the vault and its -wal/-shm are readable by this user only
  for (const warning of oldDatabaseWarnings({ env: process.env, vaultPath: ANNOTO_VAULT, cwd: process.cwd() })) console.warn(warning);
  const EXIT_NEWER_VAULT = 78; // sysexits EX_CONFIG: the image is older than its vault
  const server = await createAnnotoServer({ vaultPath: ANNOTO_VAULT, password: ANNOTO_PASSWORD, dist: ANNOTO_DIST }).catch((e: unknown) => {
    if (!(e instanceof NewerVaultError)) throw e;
    console.error(e.message);
    process.exit(EXIT_NEWER_VAULT);
  });
  server.listen(Number(PORT), HOST, () => console.log(`Annoto on http://${HOST}:${PORT} (vault: ${resolve(ANNOTO_VAULT)})`));
}
