import { emitTo, listen } from '@tauri-apps/api/event';
import type { LauncherReply, LauncherRequest } from '../lib/launcher/bridge';

type Request = LauncherRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

const REPLY_TIMEOUT_MS = 15_000;
let nextId = 0;
const pending = new Map<number, (r: LauncherReply) => void>();

let listening: Promise<unknown> | null = null;

/** Subscribe on first use (not at import), and before the first request goes out. */
function listenForReplies(): Promise<unknown> {
  listening ??= listen<LauncherReply>('launcher://reply', ({ payload }) => {
    pending.get(payload.id)?.(payload);
    pending.delete(payload.id);
  });
  return listening;
}

/** Ask the main window (whose store does the work) and wait for its answer. */
export function request(req: Request): Promise<LauncherReply> {
  const id = ++nextId;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ id, error: 'Annoto is not responding' });
    }, REPLY_TIMEOUT_MS);
    pending.set(id, (r) => { clearTimeout(timer); resolve(r); });
    listenForReplies().then(() => emitTo('main', 'launcher://request', JSON.stringify({ ...req, id }))).catch((e: unknown) => {
      pending.delete(id);
      clearTimeout(timer);
      resolve({ id, error: e instanceof Error ? e.message : String(e) });
    });
  });
}
