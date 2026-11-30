import ICAL from 'ical.js';
import type { Attendee, Occurrence, ParsedCalendar } from './types';
import { videoLink } from './video';

type Time = InstanceType<typeof ICAL.Time>;
type Component = InstanceType<typeof ICAL.Component>;

/** The text fetched for a calendar is not an ICS file (e.g. a login page). */
export class NotACalendarError extends Error {
  constructor() {
    super('Not a calendar file');
    this.name = 'NotACalendarError';
  }
}

export interface ParseOptions { calendarId: string; from: Date; to: Date; address: string | null }
/** Parses a calendar somewhere: on this thread in tests, in a worker in the app. */
export type CalendarParser = (raw: string, opts: ParseOptions) => Promise<ParsedCalendar>;

const MAX_DESCRIPTION = 600;
// ponytail: a series is expanded at most this many steps from its first start; a daily
// series begun more than ~50 years ago would stop short — raise it if a person has one.
const MAX_STEPS = 20_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const text = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s || null;
};
const pad = (n: number) => String(n).padStart(2, '0');
const dateOf = (t: Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;
const addressOf = (v: unknown) => String(v).replace(/^mailto:/i, '').trim().toLowerCase();
/** A name for an address with no CN: its local part in words, 'sam.rivera@x' → 'Sam Rivera'; none when it has no words. */
const nameOf = (addr: string): string | null => addr.split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || null;
/** Addresses inside a CN, with the brackets around them: 'Tom (tom@x.org)' → 'Tom'. */
const ADDRESS_IN_TEXT = /[<([]?\s*[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[^\s@<>()[\]]+\s*[>)\]]?/g;
const localMidnight = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

/** UID, plus the original start for an occurrence of a series (a date for an all-day series). */
function identity(uid: string, recurrenceId: Time | null): string {
  if (!recurrenceId) return uid;
  return `${uid}@${recurrenceId.isDate ? dateOf(recurrenceId) : recurrenceId.toJSDate().toISOString()}`;
}

/** An end after the start: a missing one is the start (timed) or the next day (all-day). */
function endOf(start: Time, end: Time | null): Time {
  if (end && end.compare(start) > 0) return end;
  if (!start.isDate) return start;
  const next = start.clone();
  next.adjust(1, 0, 0, 0);
  return next;
}

/** Google's addresses for rooms and for shared calendars: never a person. */
const NOT_A_PERSON = /@(resource|group)\.calendar\.google\.com$/;
const LEFT_OUT_KINDS = new Set(['RESOURCE', 'ROOM', 'GROUP']);

/**
 * The people in a meeting, organiser first, and whether the person declined. Left out: the person,
 * rooms, groups and anyone who declined. A CN that is itself an address counts as none, so a name
 * is made from the address instead.
 */
function people(comp: Component, address: string | null): { attendees: Attendee[]; declined: boolean } {
  const self = address?.trim().toLowerCase() || null;
  const attendees: Attendee[] = [];
  const seen = new Set<string>(self ? [self] : []);
  let declined = false;
  const add = (addr: string, cn: unknown) => {
    // Only a real address is a key: Outlook publishes hidden ones as 'invalid:nomail', shared by everyone.
    const email = EMAIL_RE.test(addr) ? addr : null;
    if (email && NOT_A_PERSON.test(email)) return;
    const name = text(text(cn)?.replace(ADDRESS_IN_TEXT, ' ').replace(/\s+/g, ' ')) ?? (email ? nameOf(email) : null);
    if (!name) return;
    const id = email ?? `name:${name.toLowerCase()}`;
    if (seen.has(id)) return;
    seen.add(id);
    attendees.push({ name, email });
  };
  const organizer = comp.getFirstProperty('organizer');
  if (organizer) add(addressOf(organizer.getFirstValue()), organizer.getParameter('cn'));
  for (const p of comp.getAllProperties('attendee')) {
    const addr = addressOf(p.getFirstValue());
    if (addr === self) {
      declined ||= String(p.getParameter('partstat') ?? '').toUpperCase() === 'DECLINED';
      continue;
    }
    if (LEFT_OUT_KINDS.has(String(p.getParameter('cutype') ?? '').toUpperCase())) continue;
    if (String(p.getParameter('partstat') ?? '').toUpperCase() === 'DECLINED') continue;
    add(addr, p.getParameter('cn'));
  }
  return { attendees, declined };
}

/** What every occurrence of one VEVENT shares; null when it is cancelled or declined. */
type Shared = Pick<Occurrence, 'title' | 'location' | 'description' | 'attendees' | 'videoUrl'> | null;

function shared(comp: Component, address: string | null): Shared {
  if (String(comp.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return null;
  const { attendees, declined } = people(comp, address);
  if (declined) return null;
  const location = text(comp.getFirstPropertyValue('location'));
  const description = text(comp.getFirstPropertyValue('description'));
  return {
    title: text(comp.getFirstPropertyValue('summary')) ?? 'Busy',
    location,
    description: description ? description.slice(0, MAX_DESCRIPTION) : null,
    attendees,
    videoUrl: videoLink({
      conference: text(comp.getFirstPropertyValue('x-google-conference')),
      url: text(comp.getFirstPropertyValue('url')),
      location,
      description,
    }),
  };
}

function occurrence(calendarId: string, key: string, common: Shared, start: Time, end: Time): Occurrence | null {
  if (!common) return null;
  const allDay = start.isDate;
  return {
    key,
    calendarId,
    start: allDay ? dateOf(start) : start.toJSDate().toISOString(),
    end: allDay ? dateOf(end) : end.toJSDate().toISOString(),
    allDay,
    ...common,
  };
}

const DAY_MS = 86_400_000;
const TZID_RE = /TZID=("?)([^";:\r\n]+)\1/g;

/** Minutes east of UTC of the formatter's zone at `ms`, from the system's zone data. */
function offsetMinutes(fmt: Intl.DateTimeFormat, ms: number): number {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - ms) / 60_000);
}

const icsOffset = (min: number) => `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}${pad(Math.abs(min) % 60)}`;
const icsLocal = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
};
const observance = (kind: string, localMs: number, from: number, to: number) =>
  [`BEGIN:${kind}`, `DTSTART:${icsLocal(localMs)}`, `TZOFFSETFROM:${icsOffset(from)}`, `TZOFFSETTO:${icsOffset(to)}`, `END:${kind}`].join('\r\n');

/**
 * A VTIMEZONE for an IANA zone a file uses without defining it, built from the system's zone
 * data: one observance per offset change from `fromYear` to `toYear`. Null when the system does
 * not know the name (e.g. a Windows zone name; Outlook defines those in the file).
 */
function systemZone(zone: string, fromYear: number, toYear: number): Component | null {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  } catch {
    return null;
  }
  const start = Date.UTC(fromYear, 0, 1);
  const end = Date.UTC(toYear + 1, 0, 1);
  let prev = offsetMinutes(fmt, start);
  const observances = [observance('STANDARD', start + prev * 60_000, prev, prev)];
  for (let t = start + DAY_MS; t <= end; t += DAY_MS) {
    const now = offsetMinutes(fmt, t);
    if (now === prev) continue;
    let lo = t - DAY_MS;
    let hi = t;
    while (hi - lo > 60_000) {
      const mid = Math.floor((lo + hi) / 2);
      if (offsetMinutes(fmt, mid) === prev) lo = mid;
      else hi = mid;
    }
    // The change's onset is written in the local time in force before it.
    observances.push(observance(now > prev ? 'DAYLIGHT' : 'STANDARD', hi + prev * 60_000, prev, now));
    prev = now;
  }
  const text = ['BEGIN:VCALENDAR', 'BEGIN:VTIMEZONE', `TZID:${zone}`, ...observances, 'END:VTIMEZONE', 'END:VCALENDAR'].join('\r\n');
  return new ICAL.Component(ICAL.parse(text)).getFirstSubcomponent('vtimezone');
}

function overlaps(o: Occurrence, from: number, to: number): boolean {
  const start = o.allDay ? localMidnight(o.start) : Date.parse(o.start);
  const end = o.allDay ? localMidnight(o.end) : Date.parse(o.end);
  return start < to && (end > from || (end === start && start >= from));
}

/**
 * A calendar's occurrences between `from` and `to` (spec 2026-10-19 §4.2): series expanded
 * with their excluded dates and overrides, times in their own zones, cancelled meetings and
 * the ones `address` declined left out.
 */
export function parseCalendar(raw: string, opts: ParseOptions): ParsedCalendar {
  if (!/BEGIN:VCALENDAR/i.test(raw)) throw new NotACalendarError();
  let root: Component;
  try {
    root = new ICAL.Component(ICAL.parse(raw));
  } catch {
    throw new NotACalendarError();
  }
  // Zones first: event times read their TZID through the service.
  const defined = new Set<string>();
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    ICAL.TimezoneService.register(tz);
    defined.add(String(tz.getFirstPropertyValue('tzid')));
  }
  // A zone named but not defined would be read as this computer's time: build it from the system.
  // ponytail: built once per worker for the years around the window; a restart covers later years.
  for (const zone of new Set([...raw.matchAll(TZID_RE)].map((m) => m[2]))) {
    if (defined.has(zone) || ICAL.TimezoneService.has(zone)) continue;
    const tz = systemZone(zone, opts.from.getUTCFullYear() - 1, opts.to.getUTCFullYear() + 1);
    if (tz) ICAL.TimezoneService.register(tz);
  }

  // A series and its overrides share a UID; relating them here spares ical.js a scan of
  // the whole calendar per event.
  const byUid = new Map<string, { master: Component | null; overrides: Component[] }>();
  root.getAllSubcomponents('vevent').forEach((comp, i) => {
    const uid = text(comp.getFirstPropertyValue('uid')) ?? `no-uid-${i}`;
    const group = byUid.get(uid) ?? { master: null, overrides: [] };
    if (comp.hasProperty('recurrence-id')) group.overrides.push(comp);
    else group.master = comp;
    byUid.set(uid, group);
  });

  const from = opts.from.getTime();
  const to = opts.to.getTime();
  const out: Occurrence[] = [];
  const keep = (o: Occurrence | null) => {
    if (o && overlaps(o, from, to)) out.push(o);
  };
  // A series' occurrences share their VEVENT's people, links and text: read them once.
  const cache = new Map<Component, Shared>();
  const common = (comp: Component) => {
    if (!cache.has(comp)) cache.set(comp, shared(comp, opts.address));
    return cache.get(comp) ?? null;
  };
  const expand = (uid: string, master: Component | null, overrides: Component[]) => {
    if (!master) {
      for (const comp of overrides) {
        const ev = new ICAL.Event(comp, { exceptions: [] });
        keep(occurrence(opts.calendarId, identity(uid, ev.recurrenceId), common(comp), ev.startDate, endOf(ev.startDate, ev.endDate)));
      }
      return;
    }
    const event = new ICAL.Event(master, { strictExceptions: true, exceptions: overrides });
    if (!event.isRecurring()) {
      keep(occurrence(opts.calendarId, uid, common(master), event.startDate, endOf(event.startDate, event.endDate)));
      return;
    }
    // Occurrences that end before the window are skipped without reading their details,
    // unless the series has overrides (one could move into the window).
    const span = endOf(event.startDate, event.endDate).toJSDate().getTime() - event.startDate.toJSDate().getTime();
    const it = event.iterator();
    for (let next = it.next(), steps = 0; next && steps < MAX_STEPS; next = it.next(), steps++) {
      const at = next.toJSDate().getTime();
      if (at > to) break;
      if (overrides.length === 0 && at + span < from) continue;
      const d = event.getOccurrenceDetails(next);
      keep(occurrence(opts.calendarId, identity(uid, d.recurrenceId), common(d.item.component), d.startDate, endOf(d.startDate, d.endDate)));
    }
  };
  for (const [uid, { master, overrides }] of byUid) {
    try {
      expand(uid, master, overrides);
    } catch {
      // One unreadable event (no start, a broken rule) is skipped on purpose: the rest of the
      // calendar still shows, and nobody can fix someone else's invite from here.
    }
  }
  out.sort((a, b) => a.start.localeCompare(b.start));
  const name = text(root.getFirstPropertyValue('x-wr-calname'));
  return { name, address: name && EMAIL_RE.test(name) ? name : null, occurrences: out };
}

/** The same parse, on this thread: tests and environments without workers. */
export const parseHere: CalendarParser = async (raw, opts) => parseCalendar(raw, opts);
