/** Someone in a meeting: the invite's name (or one made from the address) and the address, lower-case. */
export interface Attendee {
  name: string;
  /** Null only for events cached before emails were kept. */
  email: string | null;
}

/** One occurrence of a calendar event, as the Home and the Daily read it (spec 2026-10-19 §4.2). */
export interface Occurrence {
  /** The event's UID, plus `@` and the original start for an occurrence of a series: stays put when a meeting moves. */
  key: string;
  calendarId: string;
  /** Timed: ISO UTC instants. All-day: 'YYYY-MM-DD', end exclusive. */
  start: string;
  end: string;
  allDay: boolean;
  title: string;
  location: string | null;
  description: string | null;
  /** Organiser first; the person, rooms, groups and those who declined left out. */
  attendees: Attendee[];
  videoUrl: string | null;
}

export interface ParsedCalendar {
  /** The calendar's own name (`X-WR-CALNAME`). */
  name: string | null;
  /** That name when it is an email address (Google names a primary calendar after its owner). */
  address: string | null;
  occurrences: Occurrence[];
}
