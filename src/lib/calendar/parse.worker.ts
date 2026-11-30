/// <reference lib="webworker" />
/** Parses calendars off the main thread, so a heavy calendar never freezes the Home (spec 2026-10-19 §2). */
import { NotACalendarError, parseCalendar } from './parse';

interface Request { id: number; raw: string; calendarId: string; from: number; to: number; address: string | null }

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, raw, calendarId, from, to, address } = e.data;
  try {
    const result = parseCalendar(raw, { calendarId, from: new Date(from), to: new Date(to), address });
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, notCalendar: err instanceof NotACalendarError, message: err instanceof Error ? err.message : String(err) });
  }
};
