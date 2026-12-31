import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import type { CalendarView } from '../lib/calendar/client';
import type { Occurrence } from '../lib/calendar/types';
import { isoDayOf } from '../lib/date/day';
import type { LauncherHit, LauncherReply, LauncherRequest } from '../lib/launcher/bridge';
import { upcoming } from '../lib/launcher/events';
import { titleMatches } from '../lib/search/matchText';

/** Dev-only: `launcher.html?preview` renders the launcher in a plain browser with fake
 *  objects and events, so its layout can be checked without Tauri. `&empty`: a new
 *  workspace without a calendar. */
const hit = (objectId: string, title: string, icon: string, color: string | null, meta: string): LauncherHit => ({ objectId, title, icon, color, meta });
const OBJECTS: LauncherHit[] = [
  hit('p1', 'Quarterly planning', 'box', 'orange', 'Project'),
  hit('p2', 'Ada Lovelace', 'user', 'violet', 'Person'),
  hit('p3', 'The Pragmatic Programmer', 'book', 'amber', 'Book'),
  hit('p4', 'Planning notes', 'file-text', null, ''),
];
/** Said in a note whose title does not have the words. */
const BODY = 'The roadmap for the relaunch: budget first, then the website';

const CALENDARS: CalendarView[] = [
  { id: 'work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null },
  { id: 'home', name: 'Personal', color: 'green', host: 'calendar.example.com', address: null },
];
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Events from now on, whatever the time of day. */
function sampleEvents(now: Date) {
  const occ = (key: string, inMinutes: number, title: string, extra: Partial<Occurrence> = {}): Occurrence => ({
    key, calendarId: 'work', title, allDay: false, location: null, description: null, attendees: [], videoUrl: null,
    start: new Date(now.getTime() + inMinutes * MINUTE).toISOString(), end: new Date(now.getTime() + (inMinutes + 30) * MINUTE).toISOString(), ...extra,
  });
  const people = (...names: string[]) => names.map((name) => ({ name, email: null }));
  const tomorrow = new Date(now.getTime() + DAY).setHours(9, 30, 0, 0) - now.getTime();
  const events = [
    occ('e1', 8, 'Design sync', { videoUrl: 'https://meet.google.com/abc-defg-hij', attendees: people('Ada Lovelace', 'Sam Lee') }),
    occ('e2', 130, 'Lunch with Maya', { calendarId: 'home' }),
    occ('e3', tomorrow / MINUTE, 'Weekly planning', { attendees: people('Sam Lee') }),
  ];
  const dayOf = (o: Occurrence) => isoDayOf(new Date(o.start));
  return upcoming(Object.fromEntries(events.map((e) => [dayOf(e), events.filter((o) => dayOf(o) === dayOf(e))])), CALENDARS, now);
}

type Internals = { invoke(cmd: string, args?: unknown, options?: unknown): Promise<unknown> };

function replyTo(req: LauncherRequest, empty: boolean): LauncherReply {
  if (req.op === 'start') return { id: req.id, start: empty ? { events: [], recent: [] } : { events: sampleEvents(new Date()), recent: OBJECTS.slice(0, 3) } };
  if (req.op !== 'search') return { id: req.id, ok: true };
  const titled = OBJECTS.filter((o) => titleMatches(o.title, req.q));
  const mentioned = titleMatches(BODY, req.q) ? [{ ...OBJECTS[3], snippet: BODY }] : [];
  return { id: req.id, results: empty ? [] : [...titled, ...mentioned] };
}

export function installPreview(): void {
  document.documentElement.classList.add('lx-preview');
  const empty = new URLSearchParams(location.search).has('empty');
  mockWindows('launcher');
  mockIPC(() => null, { shouldMockEvents: true });
  // The event mock handles listen/emit but silently drops emit_to, which the launcher uses.
  const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
  const mocked = internals.invoke;
  internals.invoke = async (cmd, args, options) => {
    const a = args as { event?: string; payload?: string } | undefined;
    if (cmd !== 'plugin:event|emit_to' || a?.event !== 'launcher://request' || !a.payload) return mocked(cmd, args, options);
    // Play the main window: answer launcher://request with a launcher://reply.
    const reply = replyTo(JSON.parse(a.payload) as LauncherRequest, empty);
    setTimeout(() => void emit('launcher://reply', reply), 20);
  };
}
