import { invoke } from '@tauri-apps/api/core';
import { SyncNetworkError, SyncTimeoutError, transportOver, type RawAnswer, type SyncTransport } from './transport';

/** Rust's error text for a request that failed (src-tauri/src/sync.rs): `network: …` and `timeout: …` mean offline. */
function fromRust(e: unknown, method: string, path: string): Error {
  const text = typeof e === 'string' ? e : e instanceof Error ? e.message : String(e);
  const route = `${method} ${path.split('?')[0]}`;
  if (text.startsWith('timeout')) return new SyncTimeoutError(`Sync ${route} got no answer in time`);
  if (text.startsWith('network')) return new SyncNetworkError(`Sync ${route}: ${text}`);
  return new Error(`Sync ${route} failed: ${text}`);
}

/** Wait for `work`, or reject with the stop signal's reason as soon as it fires. The work itself runs on. */
function untilStopped<T>(work: Promise<T>, stop?: AbortSignal): Promise<T> {
  if (!stop) return work;
  if (stop.aborted) return Promise.reject(stop.reason);
  return new Promise<T>((resolve, reject) => {
    const onStop = () => reject(stop.reason);
    stop.addEventListener('abort', onStop, { once: true });
    work.then(resolve, reject).finally(() => stop.removeEventListener('abort', onStop));
  });
}

/** The vault routes through Rust's `sync_request`, which holds the server address and login (the webview's origin
 *  gets no CORS answer from the server). A stop drops the answer; Rust may finish the request. */
export function createTauriTransport(): SyncTransport {
  return transportOver((method, path, { body, transfer, stop }) =>
    untilStopped(
      invoke<RawAnswer>('sync_request', { method, path, body: body ?? null, transfer }).catch((e: unknown) => {
        throw fromRust(e, method, path);
      }),
      stop,
    ),
  );
}
