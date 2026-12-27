// Add (or subtract) whole days to an ISO 'yyyy-mm-dd' date, returning ISO.
// Parses as UTC to avoid DST/local-offset drift.
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

// Add (or subtract) whole months: the same day of the month, or its last day when the month is shorter.
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

// Long, human label for an ISO date, e.g. 'Friday, June 6, 2026'.
export function formatDayLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

// A Date's local calendar day as ISO 'yyyy-mm-dd'.
export function isoDayOf(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// A Date's local time of day, 'HH:MM' (24 hours).
export const hhmm = (d: Date): string => [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');

// The host's local calendar day as ISO 'yyyy-mm-dd'.
export function todayIso(): string {
  return isoDayOf(new Date());
}

// Milliseconds from `now` until the next local midnight (start of tomorrow).
// Always a positive value; used to schedule a "today" refresh at the day boundary.
export function msUntilNextMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0,
  );
  return nextMidnight.getTime() - now.getTime();
}

const SHORT_DATE = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); // UI is English; matches the 'Sep 21' due badges

/** 'yyyy-mm-dd' → 'Thu, Sep 24', read as a local day (no UTC shift). */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? SHORT_DATE.format(new Date(y, m - 1, d)) : iso;
}

const YEAR_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** A date property for reading: 'Wed, Dec 2' this year, 'Jan 5, 2027' any other year. */
export function dateLabel(iso: string, today: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return iso.slice(0, 4) === today.slice(0, 4) ? shortDate(iso) : YEAR_DATE.format(new Date(y, m - 1, d));
}

/** The day weeks start on, as Date.getUTCDay counts: 0 is Sunday, 1 is Monday. */
export type FirstWeekday = 0 | 1;

const DAYS_IN_WEEK = 7;

/** The first day of the week holding `iso`. */
export function firstOfWeek(iso: string, first: FirstWeekday): string {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -((weekday - first + DAYS_IN_WEEK) % DAYS_IN_WEEK));
}

/** ISO-8601 week number (weeks start Monday; week 1 holds the year's first Thursday). */
export function isoWeek(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + 4 - (dt.getUTCDay() || 7)); // Thursday of this week
  const yearStart = Date.UTC(dt.getUTCFullYear(), 0, 1);
  return Math.ceil(((dt.getTime() - yearStart) / 86400000 + 1) / 7);
}
