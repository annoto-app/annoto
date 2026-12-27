import type { SqlClient } from './SqlClient';
import { withWriteQueue } from './writeQueue';
import { addDays, isoDayOf } from '../date/day';
import type { Attendee, Occurrence } from '../calendar/types';
import type { AttendeeMemory } from '../calendar/meetingPeople';

/** How the last fetch of a calendar went (spec 2026-10-19 §4.1, §4.3). */
export interface CalendarStatus {
  calendarId: string;
  lastAttemptAt: string;
  lastSuccessAt: string | null;
  error: string | null;
  eventCount: number;
}

/** The calendars' occurrences, cached so the day shows offline (spec §4.2, §5). */
export interface CalendarRepo {
  /** A good fetch: the calendar's occurrences become exactly these. */
  replace(calendarId: string, occurrences: Occurrence[], now: string): Promise<void>;
  /** A failed fetch: the last good occurrences stay. */
  recordFailure(calendarId: string, error: string, now: string): Promise<void>;
  /** Occurrences touching a local day 'YYYY-MM-DD', in start order. */
  onDay(day: string): Promise<Occurrence[]>;
  /** The same for the days from `first` to `last`, both included, in one query. */
  between(first: string, last: string): Promise<Occurrence[]>;
  statuses(): Promise<CalendarStatus[]>;
  /** Removes the calendar's occurrences and status; meeting notes stay linked (they are the person's). */
  remove(calendarId: string): Promise<void>;
  /** Drops occurrences and statuses of calendars not in `calendarIds` (left by a removal that raced a refresh). */
  prune(calendarIds: string[]): Promise<void>;
  /** Occurrence identity → its Meeting note's object id. */
  noteLinks(): Promise<Record<string, string>>;
  linkNote(eventKey: string, objectId: string): Promise<void>;
  /** The person's answers about attendees (meeting people §4.4). */
  attendeeMemory(): Promise<AttendeeMemory>;
  /** This attendee is that Person note; replaces an earlier answer. */
  rememberPerson(key: string, personId: string): Promise<void>;
  /** Not that Person note — or, with null, not a new person. */
  refuseProposal(key: string, personId: string | null): Promise<void>;
  /** This attendee is not proposed again in this Meeting note. */
  leaveOut(noteId: string, key: string): Promise<void>;
}

interface Row {
  calendar_id: string; key: string; start_at: string; end_at: string; all_day: number; title: string;
  location: string | null; description: string | null; attendees: string; video_url: string | null;
}

const COLUMNS = 'calendar_id, key, start_at, end_at, all_day, title, location, description, attendees, video_url, first_day, last_day';
/** 12 parameters a row: 80 rows stay under SQLite's 999-parameter limit. */
const ROWS_PER_INSERT = 80;

/** The local days an occurrence covers: an all-day end is exclusive, a timed one ending at midnight stays on its day. */
export function occurrenceDays(o: Occurrence): [string, string] {
  if (o.allDay) return [o.start, o.end > o.start ? addDays(o.end, -1) : o.start];
  const start = Date.parse(o.start);
  const end = Date.parse(o.end);
  return [isoDayOf(new Date(start)), isoDayOf(new Date(end > start ? end - 1 : start))];
}

/** A cached attendee: `{ name, email }`, or a bare name from before emails were kept. */
function attendeeOf(a: unknown): Attendee[] {
  if (typeof a === 'string') return [{ name: a, email: null }];
  if (!a || typeof a !== 'object') return [];
  const { name, email } = a as Record<string, unknown>;
  return typeof name === 'string' ? [{ name, email: typeof email === 'string' ? email : null }] : [];
}

function fromRow(r: Row): Occurrence {
  const attendees: unknown = JSON.parse(r.attendees);
  return {
    key: r.key, calendarId: r.calendar_id, start: r.start_at, end: r.end_at, allDay: r.all_day === 1, title: r.title,
    location: r.location, description: r.description,
    attendees: Array.isArray(attendees) ? attendees.flatMap(attendeeOf) : [],
    videoUrl: r.video_url,
  };
}

export function createCalendarRepo(db: SqlClient): CalendarRepo {
  const between = async (first: string, last: string): Promise<Occurrence[]> => {
    const rows = await db.select<Row>('SELECT * FROM calendar_events WHERE first_day <= ? AND last_day >= ? ORDER BY start_at, calendar_id, key', [last, first]);
    return rows.map(fromRow);
  };
  return {
    // Serialized, NOT a transaction: a raw BEGIN wedges the pooled tauri backend (writeQueue.ts).
    // A crash mid-way leaves some of the old ones, which the next refresh removes.
    replace: (calendarId, occurrences, now) => withWriteQueue(db, async () => {
      for (let i = 0; i < occurrences.length; i += ROWS_PER_INSERT) {
        const chunk = occurrences.slice(i, i + ROWS_PER_INSERT);
        const params = chunk.flatMap((o) => {
          const [first, last] = occurrenceDays(o);
          return [calendarId, o.key, o.start, o.end, o.allDay ? 1 : 0, o.title, o.location, o.description, JSON.stringify(o.attendees), o.videoUrl, first, last];
        });
        // OR REPLACE: a file listing one UID twice keeps the last copy instead of failing the refresh.
        await db.execute(`INSERT OR REPLACE INTO calendar_events (${COLUMNS}) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`, params);
      }
      // The old ones go last: whoever reads the day meanwhile never finds it empty.
      await db.execute('DELETE FROM calendar_events WHERE calendar_id = ? AND key NOT IN (SELECT value FROM json_each(?))', [calendarId, JSON.stringify(occurrences.map((o) => o.key))]);
      await db.execute(
        `INSERT INTO calendar_status (calendar_id, last_attempt_at, last_success_at, error, event_count) VALUES (?, ?, ?, NULL, ?)
         ON CONFLICT(calendar_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, last_success_at = excluded.last_success_at, error = NULL, event_count = excluded.event_count`,
        [calendarId, now, now, occurrences.length],
      );
    }),
    recordFailure: (calendarId, error, now) => withWriteQueue(db, () => db.execute(
      `INSERT INTO calendar_status (calendar_id, last_attempt_at, last_success_at, error, event_count) VALUES (?, ?, NULL, ?, 0)
       ON CONFLICT(calendar_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, error = excluded.error`,
      [calendarId, now, error],
    )),
    onDay: (day) => between(day, day),
    between,
    async statuses() {
      const rows = await db.select<{ calendar_id: string; last_attempt_at: string; last_success_at: string | null; error: string | null; event_count: number }>(
        'SELECT * FROM calendar_status ORDER BY calendar_id',
      );
      return rows.map((r) => ({ calendarId: r.calendar_id, lastAttemptAt: r.last_attempt_at, lastSuccessAt: r.last_success_at, error: r.error, eventCount: r.event_count }));
    },
    prune: (calendarIds) => withWriteQueue(db, async () => {
      const marks = calendarIds.map(() => '?').join(', ');
      const keep = calendarIds.length ? `WHERE calendar_id NOT IN (${marks})` : '';
      await db.execute(`DELETE FROM calendar_events ${keep}`, calendarIds);
      await db.execute(`DELETE FROM calendar_status ${keep}`, calendarIds);
    }),
    async attendeeMemory() {
      const memory: AttendeeMemory = { is: {}, refused: {}, leftOut: {} };
      for (const r of await db.select<{ key: string; person_id: string; is_person: number }>('SELECT key, person_id, is_person FROM attendee_memory ORDER BY rowid')) {
        if (r.is_person === 1) memory.is[r.key] = r.person_id;
        else memory.refused[r.key] = [...(memory.refused[r.key] ?? []), r.person_id];
      }
      for (const r of await db.select<{ note_id: string; key: string }>('SELECT note_id, key FROM meeting_left_out ORDER BY rowid')) {
        memory.leftOut[r.note_id] = [...(memory.leftOut[r.note_id] ?? []), r.key];
      }
      return memory;
    },
    rememberPerson: (key, personId) => withWriteQueue(db, async () => {
      await db.execute('DELETE FROM attendee_memory WHERE key = ? AND is_person = 1', [key]);
      await db.execute('INSERT OR REPLACE INTO attendee_memory (key, person_id, is_person) VALUES (?, ?, 1)', [key, personId]);
    }),
    refuseProposal: (key, personId) => withWriteQueue(db, () => db.execute(
      'INSERT OR REPLACE INTO attendee_memory (key, person_id, is_person) VALUES (?, ?, 0)', [key, personId ?? ''],
    )),
    leaveOut: (noteId, key) => withWriteQueue(db, () => db.execute(
      'INSERT OR IGNORE INTO meeting_left_out (note_id, key) VALUES (?, ?)', [noteId, key],
    )),
    async noteLinks() {
      const rows = await db.select<{ event_key: string; object_id: string }>('SELECT event_key, object_id FROM calendar_notes');
      return Object.fromEntries(rows.map((r) => [r.event_key, r.object_id]));
    },
    linkNote: (eventKey, objectId) => withWriteQueue(db, () => db.execute(
      'INSERT INTO calendar_notes (event_key, object_id) VALUES (?, ?) ON CONFLICT(event_key) DO UPDATE SET object_id = excluded.object_id',
      [eventKey, objectId],
    )),
    remove: (calendarId) => withWriteQueue(db, async () => {
      await db.execute('DELETE FROM calendar_events WHERE calendar_id = ?', [calendarId]);
      await db.execute('DELETE FROM calendar_status WHERE calendar_id = ?', [calendarId]);
    }),
  };
}
