import { NotACalendarError, type CalendarParser } from './parse';
import type { ParsedCalendar } from './types';

type Reply = { id: number; ok: true; result: ParsedCalendar } | { id: number; ok: false; notCalendar: boolean; message: string };

/** A CalendarParser that runs in a module worker: parsing a big calendar never blocks the UI. */
export function workerParser(): CalendarParser {
  const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { resolve(r: ParsedCalendar): void; reject(e: Error): void }>();
  let next = 0;
  worker.onmessage = (e: MessageEvent<Reply>) => {
    const reply = e.data;
    const call = pending.get(reply.id);
    pending.delete(reply.id);
    if (!call) return;
    if (reply.ok) call.resolve(reply.result);
    else call.reject(reply.notCalendar ? new NotACalendarError() : new Error(reply.message));
  };
  // A worker that fails to start or crashes fails what it was asked, never hangs it.
  worker.onerror = (e) => {
    for (const call of pending.values()) call.reject(new Error(e.message || 'The calendar reader stopped'));
    pending.clear();
  };
  return (raw, opts) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, raw, calendarId: opts.calendarId, from: opts.from.getTime(), to: opts.to.getTime(), address: opts.address });
  });
}
