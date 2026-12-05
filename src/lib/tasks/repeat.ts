// Repeat rules for to-dos. A rule is stored as text on the to-do's date pill, in a small subset of the iCalendar
// RRULE grammar (RFC 5545): FREQ=DAILY|WEEKLY|MONTHLY, INTERVAL, BYDAY (weekly), BYMONTHDAY (monthly).
// Dates are ISO 'yyyy-mm-dd' days, computed in UTC so no time zone or DST shift moves them.
import { addDays } from '../date/day';

export type RepeatRule =
  | { freq: 'daily'; interval: number }
  /** `days`: 0 = Sunday … 6 = Saturday, sorted, at least one. */
  | { freq: 'weekly'; interval: number; days: readonly number[] }
  /** `day`: 1–31; a month without it uses its last day. */
  | { freq: 'monthly'; interval: number; day: number };

const MAX_INTERVAL = 99;
const MAX_RULE_LENGTH = 80;
const DAY_MS = 86_400_000;
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WORK_WEEK = [1, 2, 3, 4, 5];
const MIN_DAY_PREFIX = 3;

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const validInterval = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= MAX_INTERVAL;
const validMonthDay = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 31;
const sortedDays = (days: Iterable<number>): number[] => [...new Set(days)].sort((a, b) => a - b);

// ── Stored text ─────────────────────────────────────────────────────────────

export function formatRule(rule: RepeatRule): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'weekly') parts.push(`BYDAY=${sortedDays(rule.days).map((d) => BYDAY[d]).join(',')}`);
  if (rule.freq === 'monthly') parts.push(`BYMONTHDAY=${rule.day}`);
  return parts.join(';');
}

/** The rule in `raw`, or null for anything this version does not fully understand (it then never repeats). */
export function parseRule(raw: unknown): RepeatRule | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_RULE_LENGTH) return null;
  const fields = new Map<string, string>();
  for (const part of raw.split(';')) {
    const [key, value, extra] = part.split('=');
    if (!key || value === undefined || extra !== undefined || fields.has(key)) return null;
    fields.set(key, value);
  }
  const intervalText = fields.get('INTERVAL') ?? '1';
  const interval = /^\d+$/.test(intervalText) ? Number(intervalText) : NaN;
  if (!validInterval(interval)) return null;
  const freq = fields.get('FREQ');
  const allowed = freq === 'WEEKLY' ? 'BYDAY' : freq === 'MONTHLY' ? 'BYMONTHDAY' : null;
  for (const key of fields.keys()) if (key !== 'FREQ' && key !== 'INTERVAL' && key !== allowed) return null;
  if (freq === 'DAILY') return { freq: 'daily', interval };
  if (freq === 'WEEKLY') {
    const codes = (fields.get('BYDAY') ?? '').split(',');
    const days = codes.map((c) => BYDAY.indexOf(c));
    if (days.some((d) => d < 0)) return null;
    return { freq: 'weekly', interval, days: sortedDays(days) };
  }
  if (freq === 'MONTHLY') {
    const text = fields.get('BYMONTHDAY') ?? '';
    const day = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
    return validMonthDay(day) ? { freq: 'monthly', interval, day } : null;
  }
  return null;
}

// ── Words ───────────────────────────────────────────────────────────────────

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

function listWords(words: string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** 'Every Monday and Thursday', 'Every 3 days', 'Every month on the 15th'. */
export function describeRule(rule: RepeatRule): string {
  if (rule.freq === 'daily') return rule.interval === 1 ? 'Every day' : `Every ${rule.interval} days`;
  if (rule.freq === 'monthly') {
    const every = rule.interval === 1 ? 'Every month' : `Every ${rule.interval} months`;
    return `${every} on the ${ordinal(rule.day)}`;
  }
  if (rule.interval === 1 && rule.days.join() === WORK_WEEK.join()) return 'Every weekday';
  // Monday first, as people list a week.
  const names = [...rule.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => cap(WEEKDAY_NAMES[d]));
  return rule.interval === 1 ? `Every ${listWords(names)}` : `Every ${rule.interval} weeks on ${listWords(names)}`;
}

// ── Typed shorthand ─────────────────────────────────────────────────────────

const SHORTHAND: Record<string, string> = {
  daily: 'every day', weekly: 'every week', monthly: 'every month', weekdays: 'every weekday',
};

function weekdayOf(token: string): number | null {
  const t = token.length > MIN_DAY_PREFIX && token.endsWith('s') ? token.slice(0, -1) : token;
  if (t.length < MIN_DAY_PREFIX) return null;
  const i = WEEKDAY_NAMES.findIndex((name) => name.startsWith(t));
  return i === -1 ? null : i;
}

/** 'mon, thu', 'tuesday and friday', 'mon wed & fri' → sorted weekdays; null when any word is not a weekday. */
function parseDayList(text: string): number[] | null {
  const tokens = text.split(/\s*(?:,|&|\band\b)\s*|\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const days = tokens.map(weekdayOf);
  return days.some((d) => d === null) ? null : sortedDays(days as number[]);
}

function parseMonthDay(text: string): number | null {
  const m = /^(?:the )?(\d{1,2})(?:st|nd|rd|th)?$/.exec(text);
  const day = m ? Number(m[1]) : NaN;
  return validMonthDay(day) ? day : null;
}

function dayOfWeek(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** What follows 'every [N|other]': the unit and its optional 'on …' part. */
function parseUnit(rest: string, interval: number, today: string): RepeatRule | null {
  const [unit, on] = rest.split(/ on /, 2) as [string, string | undefined];
  if (/^days?$/.test(unit)) return on === undefined ? { freq: 'daily', interval } : null;
  if (/^weekdays?$/.test(unit)) return interval === 1 && on === undefined ? { freq: 'weekly', interval, days: WORK_WEEK } : null;
  if (/^weeks?$/.test(unit)) {
    const days = on === undefined ? [dayOfWeek(today)] : parseDayList(on);
    return days ? { freq: 'weekly', interval, days } : null;
  }
  if (/^months?$/.test(unit)) {
    const day = on === undefined ? Number(today.slice(8, 10)) : parseMonthDay(on);
    return day ? { freq: 'monthly', interval, day } : null;
  }
  if (interval !== 1 || on !== undefined) return null;
  const monthDay = /^\d{1,2}(?:st|nd|rd|th)$/.test(unit) ? parseMonthDay(unit) : null;
  if (monthDay) return { freq: 'monthly', interval, day: monthDay };
  const days = parseDayList(unit);
  return days ? { freq: 'weekly', interval, days } : null;
}

/**
 * A rule typed in plain English, or null: 'every day', 'every 3 days', 'every other week', 'every Monday',
 * 'every mon, thu', 'every weekday', 'every month on the 15th', 'every 15th', 'daily', 'weekly', 'monthly'.
 * A week or month without a day takes today's.
 */
export function parseRepeatText(input: string, today: string): RepeatRule | null {
  let s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  const [head, ...tail] = s.split(' ');
  if (SHORTHAND[head]) s = [SHORTHAND[head], ...tail].join(' ');
  if (!s.startsWith('every ')) return null;
  let rest = s.slice('every '.length);
  let interval = 1;
  const count = /^(\d{1,3}|other) (.+)$/.exec(rest);
  if (count) {
    interval = count[1] === 'other' ? 2 : Number(count[1]);
    if (!validInterval(interval)) return null;
    rest = count[2];
  }
  return parseUnit(rest, interval, today);
}

// ── Dates ───────────────────────────────────────────────────────────────────

const toMs = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const daysBetween = (from: string, to: string): number => Math.round((toMs(to) - toMs(from)) / DAY_MS);
const mondayOf = (iso: string): string => addDays(iso, -((dayOfWeek(iso) + 6) % 7));

/** `day` of the month `monthIndex` months after January of `year`, or its last day when shorter. */
function monthDate(year: number, monthIndex: number, day: number): string {
  const y = year + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
}

/** The first day of the series on or after `today`: where a newly typed rule starts. */
export function firstOccurrence(rule: RepeatRule, today: string): string {
  if (rule.freq === 'daily') return today;
  if (rule.freq === 'weekly') {
    let d = today;
    while (!rule.days.includes(dayOfWeek(d))) d = addDays(d, 1);
    return d;
  }
  const [y, m] = today.split('-').map(Number);
  const thisMonth = monthDate(y, m - 1, rule.day);
  return thisMonth >= today ? thisMonth : monthDate(y, m, rule.day);
}

/**
 * The next due day after a to-do due `due` is done on `today`: the first day of the series anchored at `due`
 * that is after both. Done late, the past days are skipped; the cadence stays the series'.
 */
export function nextOccurrence(rule: RepeatRule, due: string, today: string): string {
  const floor = due > today ? due : today;
  if (rule.freq === 'daily') {
    const steps = Math.floor(daysBetween(due, floor) / rule.interval) + 1;
    return addDays(due, steps * rule.interval);
  }
  if (rule.freq === 'weekly') {
    const anchor = mondayOf(due);
    // ponytail: a day-by-day scan, at most 7 × interval (≤ 693) steps.
    for (let d = addDays(floor, 1); ; d = addDays(d, 1)) {
      const week = daysBetween(anchor, mondayOf(d)) / 7;
      if (week % rule.interval === 0 && rule.days.includes(dayOfWeek(d))) return d;
    }
  }
  const [y, m] = due.split('-').map(Number);
  const [fy, fm] = floor.split('-').map(Number);
  let k = Math.floor(((fy - y) * 12 + (fm - m)) / rule.interval);
  for (;; k++) {
    const candidate = monthDate(y, m - 1 + k * rule.interval, rule.day);
    if (candidate > floor) return candidate;
  }
}
