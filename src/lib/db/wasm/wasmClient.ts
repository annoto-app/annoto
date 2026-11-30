import type { SqlClient } from '../SqlClient';
import type { SqlQuery, SqlRequest, SqlResponse, WorkerReady } from './sqliteHandler';

/** OPFS is missing or blocked in this browser (no sync access handles, private mode, storage turned off). */
export class StorageUnavailableError extends Error {
  name = 'StorageUnavailableError';
}

/** Another tab (or a worker still shutting down) holds the database's storage pool. */
export class DatabaseBusyError extends Error {
  name = 'DatabaseBusyError';
}

/** The worker never said whether the database opened (a stalled wasm download, a hung storage call). */
export class DatabaseTimeoutError extends Error {
  name = 'DatabaseTimeoutError';
}

/** How long the worker may take to open the database (P2-R16). */
export const READY_TIMEOUT_MS = 20_000;
/** A busy open is tried this many times, BUSY_RETRY_MS apart: about 2 s, enough for a reloading tab's old worker
 *  to let go (P2-R15). */
export const BUSY_ATTEMPTS = 5;
export const BUSY_RETRY_MS = 500;

export interface WasmDatabase extends SqlClient {
  /** Removes the database file, then closes this client. */
  wipe(): Promise<void>;
  /** Stops the worker; pending and later requests fail. */
  close(): void;
}

const spawnWorker = (): Worker =>
  new Worker(new URL('./sqliteWorker.ts', import.meta.url), { type: 'module', name: 'annoto-sqlite' });

// The Worker's `error` is an ErrorEvent with a message when its script threw, a bare Event when it failed to load.
const workerStopped = (event: Event): Error => {
  const detail = (event as Partial<ErrorEvent>).message;
  return new Error(`The database worker stopped${detail ? `: ${detail}` : ''}`);
};

/** Resolves once the worker reports the database open; rejects with a typed error when it cannot open it, or does
 *  not answer within `timeoutMs`. */
function whenReady(worker: Worker, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const seconds = Math.round(timeoutMs / 1000);
      // Most often the first download of the database engine on a slow link (M6).
      settle(() => reject(new DatabaseTimeoutError(`The database did not start within ${seconds} seconds. Check the connection, then reload.`)));
    }, timeoutMs);
    const settle = (finish: () => void) => {
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      finish();
    };
    const onMessage = (event: MessageEvent<WorkerReady>) => {
      const msg = event.data;
      if (msg.ready) settle(resolve);
      else if (msg.reason === 'busy') settle(() => reject(new DatabaseBusyError(msg.message)));
      else settle(() => reject(new StorageUnavailableError(msg.message)));
    };
    const onError = (event: Event) => settle(() => reject(workerStopped(event)));
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
  });
}

type Pending = { resolve: (rows: unknown[]) => void; reject: (e: Error) => void };

function connect(worker: Worker): WasmDatabase {
  const pending = new Map<number, Pending>();
  let nextId = 0;
  let stopped: Error | null = null;

  // A stopped worker fails everything it was asked and everything asked later, never leaves a caller hanging.
  const stop = (reason: Error) => {
    if (stopped) return;
    stopped = reason;
    worker.terminate();
    for (const call of pending.values()) call.reject(reason);
    pending.clear();
  };

  worker.addEventListener('message', (event: MessageEvent<SqlResponse>) => {
    const res = event.data;
    const call = pending.get(res.id);
    if (!call) return;
    pending.delete(res.id);
    if (res.ok) call.resolve(res.rows ?? []);
    else call.reject(new Error(res.error));
  });
  worker.addEventListener('error', (event) => stop(workerStopped(event)));

  const send = (req: Omit<SqlQuery, 'id'> | { kind: 'wipe' }): Promise<unknown[]> => {
    if (stopped) return Promise.reject(stopped);
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ ...req, id } as SqlRequest);
      } catch (e) {
        // A param the structured clone cannot copy (a function, a symbol) fails this call only.
        pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  };
  const close = () => stop(new Error('The database is closed'));

  return {
    async execute(sql, params = []) {
      await send({ kind: 'execute', sql, params });
    },
    async select<T>(sql: string, params: unknown[] = []) {
      return (await send({ kind: 'select', sql, params })) as T[];
    },
    async wipe() {
      // The worker closes its database before wiping, so the client is done either way.
      try {
        await send({ kind: 'wipe' });
      } finally {
        close();
      }
    },
    close,
  };
}

/** A SqlClient over sqlite-wasm in a dedicated worker (OPFS sync access handles exist only in workers). */
export async function createWasmClient(
  worker: Worker = spawnWorker(),
  { readyTimeoutMs = READY_TIMEOUT_MS }: { readyTimeoutMs?: number } = {},
): Promise<WasmDatabase> {
  try {
    await whenReady(worker, readyTimeoutMs);
  } catch (e) {
    worker.terminate();
    throw e;
  }
  return connect(worker);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The web boot's open: createWasmClient in a fresh worker, tried again while the database is busy, so a reload
 *  rides out the old page's worker letting go. Any other failure is reported at once. */
export async function openWasmDatabase({ spawn = spawnWorker }: { spawn?: () => Worker } = {}): Promise<WasmDatabase> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await createWasmClient(spawn());
    } catch (e) {
      if (!(e instanceof DatabaseBusyError) || attempt >= BUSY_ATTEMPTS) throw e;
      await sleep(BUSY_RETRY_MS);
    }
  }
}
