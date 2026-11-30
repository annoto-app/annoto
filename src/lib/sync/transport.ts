import type { Keyring, PullPage, PulledChange, PushChange, PushResult, RevInfo } from './protocol';

/** The sync endpoints (spec §10). Every row travels as base64 ciphertext; nothing here sees plaintext. */
export interface SyncTransport {
  getVault(): Promise<Keyring | null>;
  putVault(k: Keyring): Promise<void>;
  rewrap(expectedWrappedDk: string, k: Keyring): Promise<void>;
  /** Empties the server of the vault `vaultId`: rows and keyring. Throws (409) when it holds another one or none. */
  eraseVault(vaultId: string): Promise<void>;
  /** `signal` (push, pull, row): aborts the request in flight, so a Lock does not wait out its time limit. */
  push(device: string, changes: PushChange[], signal?: AbortSignal): Promise<{ results: PushResult[]; lastRev: number }>;
  pull(since: number, limit: number, blobs: boolean, signal?: AbortSignal): Promise<PullPage>;
  row(rowId: string, signal?: AbortSignal): Promise<PulledChange | null>;
  /** The vault's latest revision and the id of the vault the server holds (P2-R24). */
  rev(): Promise<RevInfo>;
  /** A long poll: the same answer as rev(), once the vault is past `after` or the server's wait (REV_WAIT_MS) ran
   *  out. A server from before long polls answers at once. */
  watch(after: number, signal?: AbortSignal): Promise<RevInfo>;
}

/** How long a small request (the revision, the keyring, one row) may take, its answer read included (I3). */
export const REQUEST_TIMEOUT_MS = 30_000;
/** How long a push or a pull page may take: each carries up to several MB of ciphertext. */
export const TRANSFER_TIMEOUT_MS = 120_000;

/** The server did not answer in time: a dead connection after a network switch, a proxy holding the socket. It
 *  counts as offline, as a network failure does. */
export class SyncTimeoutError extends Error {
  name = 'SyncTimeoutError';
}

/** The network failed, seen by a layer below fetch (the Mac's Rust requests). Counts as offline. */
export class SyncNetworkError extends Error {
  name = 'SyncNetworkError';
}

/** The network failed or a request timed out. fetch rejects with a TypeError when the network fails: "Failed to
 *  fetch" (Chromium), "Load failed" (WebKit), "NetworkError when attempting to fetch resource." (Firefox). */
export function isNetworkError(e: unknown): boolean {
  return e instanceof SyncTimeoutError || e instanceof SyncNetworkError || (e instanceof TypeError && /fetch|network|load failed/i.test(e.message));
}

export interface FetchTimeouts {
  /** Default REQUEST_TIMEOUT_MS. */
  requestMs?: number;
  /** Default TRANSFER_TIMEOUT_MS. */
  transferMs?: number;
}

/** A server answer read in full. */
export interface RawAnswer {
  status: number;
  body: string;
}

/** Send one request and read its whole answer. `transfer`: a push or pull page, which gets the longer time limit.
 *  Rejects with a SyncTimeoutError past the limit, with an error `isNetworkError()` accepts when the network fails,
 *  and with the stop signal's reason when stopped. */
export type SendRequest = (
  method: string,
  path: string,
  opts: { body?: string; transfer: boolean; stop?: AbortSignal },
) => Promise<RawAnswer>;

/** The vault routes over any way of sending: one place maps the statuses, so the browser and the Mac cannot drift.
 *  null when `missingIsNull` and the server holds no such thing: 204 (P2-R23), or 404 from a server before it.
 *  Any other non-2xx throws with the server's text. */
export function transportOver(send: SendRequest): SyncTransport {
  async function request(
    method: string,
    path: string,
    { body, missingIsNull = false, stop, transfer = false }: { body?: unknown; missingIsNull?: boolean; stop?: AbortSignal; transfer?: boolean } = {},
  ): Promise<string | null> {
    const res = await send(method, path, { body: body === undefined ? undefined : JSON.stringify(body), transfer, stop });
    if (missingIsNull && (res.status === 204 || res.status === 404)) return null;
    if (res.status < 200 || res.status > 299) throw new Error(`Sync ${method} ${path.split('?')[0]} failed: ${res.status} ${res.body}`);
    return res.body;
  }
  const json = async <T>(method: string, path: string, opts: Parameters<typeof request>[2] = {}): Promise<T> =>
    JSON.parse((await request(method, path, opts)) as string) as T;
  const maybe = async <T>(path: string, stop?: AbortSignal): Promise<T | null> => {
    const body = await request('GET', path, { missingIsNull: true, stop });
    return body === null ? null : (JSON.parse(body) as T);
  };

  return {
    getVault: () => maybe<Keyring>('/api/vault'),
    async putVault(k) {
      await request('PUT', '/api/vault', { body: k });
    },
    async rewrap(expectedWrappedDk, keyring) {
      await request('POST', '/api/vault/rewrap', { body: { expectedWrappedDk, keyring } });
    },
    async eraseVault(vaultId) {
      await request('POST', '/api/vault/erase', { body: { vaultId } });
    },
    push: (device, changes, stop) => json('POST', '/api/push', { body: { device, changes }, stop, transfer: true }),
    pull: (since, limit, blobs, stop) =>
      json('GET', `/api/pull?since=${since}&limit=${limit}&blobs=${blobs ? 1 : 0}`, { stop, transfer: true }),
    row: (rowId, stop) => maybe<PulledChange>(`/api/row/${encodeURIComponent(rowId)}`, stop),
    rev: () => revAt('/api/rev'),
    watch: (after, stop) => revAt(`/api/rev?after=${after}`, stop),
  };

  async function revAt(path: string, stop?: AbortSignal): Promise<RevInfo> {
    const { rev, vaultId } = await json<{ rev: number; vaultId?: unknown }>('GET', path, { stop });
    return { rev, vaultId: typeof vaultId === 'string' ? vaultId : null };
  }
}

/** Over HTTP to the server's vault routes. `authorization` is a full header value (e.g. `Basic …`). */
export function createFetchTransport(base: string, authorization?: string, timeouts: FetchTimeouts = {}): SyncTransport {
  const root = base.replace(/\/+$/, '');
  const { requestMs = REQUEST_TIMEOUT_MS, transferMs = TRANSFER_TIMEOUT_MS } = timeouts;

  return transportOver(async (method, path, { body, transfer, stop }) => {
    const ms = transfer ? transferMs : requestMs;
    const headers: Record<string, string> = {};
    if (authorization) headers.Authorization = authorization;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const timeout = AbortSignal.timeout(ms);
    const signal = stop ? AbortSignal.any([timeout, stop]) : timeout;
    try {
      // The time limit covers reading the answer too (I3).
      const res = await fetch(root + path, { method, headers, body, signal });
      return { status: res.status, body: await res.text() };
    } catch (e) {
      if (timeout.aborted && !stop?.aborted) {
        throw new SyncTimeoutError(`Sync ${method} ${path.split('?')[0]} got no answer within ${Math.round(ms / 1000)} s`, { cause: e });
      }
      throw e;
    }
  });
}
