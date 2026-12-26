import { addDays, addMonths } from '../date/day';

// ── Constants ──────────────────────────────────────────────────────────────

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** 1 to 12 from three letters of a month's name or more ('dec', 'sept', 'december'); 0 when it is none. */
const monthOf = (word: string): number => (word.length < 3 ? 0 : MONTHS.findIndex((m) => m.startsWith(word)) + 1);

// Days-of-week; index matches Date.getUTCDay() (0=Sun)
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// ── Helpers ────────────────────────────────────────────────────────────────

/** Build an ISO string from year, 1-based month, 1-based day.
 *  Returns null when the resulting date's UTC components don't round-trip
 *  (i.e. the calendar date is invalid, e.g. Feb 30 or Jun 32). */
function buildIso(year: number, month: number, day: number): string | null {
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/** Return the abbreviated month label ('Jun 18') from year/month/day. */
function monthDayLabel(month: number, day: number): string {
  const abbrs = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${abbrs[month - 1]} ${day}`;
}

/** Capitalise the first letter of a string. */
function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

// ── Public API ─────────────────────────────────────────────────────────────

export interface ParsedDate {
  date: string;  // ISO 'yyyy-mm-dd'
  label: string; // Human-readable label
}

/**
 * Parse a natural-language date expression relative to `todayIso`.
 *
 * Supported forms (case-insensitive, trimmed):
 *   today · tomorrow · yesterday · next week (+7d) · next month
 *   in 3 days · in 2 weeks · in a month
 *   weekday names (Monday … Sunday) — NEVER today; same weekday → +7
 *   next friday: the Friday of the week after this one (weeks start on Monday)
 *   Mon DD / DD Mon, with a year or not   (a month's name or its start; past date without a year → next year)
 *   yyyy-mm-dd        (ISO passthrough, validated)
 *
 * Returns null for empty, whitespace-only, or unrecognised input.
 */
export function parseNaturalDate(input: string, todayIso: string): ParsedDate | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;

  // ── today / tomorrow / next week ──────────────────────────────────────────
  if (s === 'today') {
    return { date: todayIso, label: 'Today' };
  }

  if (s === 'tomorrow') {
    const date = addDays(todayIso, 1);
    return { date, label: 'Tomorrow' };
  }

  if (s === 'next week') {
    const date = addDays(todayIso, 7);
    return { date, label: 'Next week' };
  }

  if (s === 'yesterday') return { date: addDays(todayIso, -1), label: 'Yesterday' };
  if (s === 'next month') return { date: addMonths(todayIso, 1), label: 'Next month' };

  // ── in 3 weeks ────────────────────────────────────────────────────────────
  const away = /^in (an?|\d{1,3}) (day|week|month)s?$/.exec(s);
  if (away) {
    const n = /^\d/.test(away[1]) ? Number(away[1]) : 1;
    const date = away[2] === 'month' ? addMonths(todayIso, n) : addDays(todayIso, away[2] === 'week' ? n * 7 : n);
    return { date, label: capitalise(s) };
  }

  // ── next friday ───────────────────────────────────────────────────────────
  const nextWeekday = /^next ([a-z]+)$/.exec(s);
  const wanted = nextWeekday ? WEEKDAY_NAMES.indexOf(nextWeekday[1]) : -1;
  if (wanted !== -1) {
    const [y, m, d] = todayIso.split('-').map(Number);
    const fromMonday = (dow: number) => (dow + 6) % 7;
    const thisMonday = addDays(todayIso, -fromMonday(new Date(Date.UTC(y, m - 1, d)).getUTCDay()));
    return { date: addDays(thisMonday, 7 + fromMonday(wanted)), label: `Next ${capitalise(WEEKDAY_NAMES[wanted])}` };
  }

  // ── weekday names ─────────────────────────────────────────────────────────
  const weekdayIndex = WEEKDAY_NAMES.indexOf(s);
  if (weekdayIndex !== -1) {
    const todayParts = todayIso.split('-').map(Number);
    const todayDt = new Date(Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]));
    const todayDow = todayDt.getUTCDay(); // 0=Sun
    let daysAhead = weekdayIndex - todayDow;
    // Always move to a FUTURE day — never return today
    if (daysAhead <= 0) daysAhead += 7;
    const date = addDays(todayIso, daysAhead);
    const label = capitalise(WEEKDAY_NAMES[weekdayIndex]);
    return { date, label };
  }

  // ── Mon DD  or  DD Mon ────────────────────────────────────────────────────
  const monthDayMatch =
    /^([a-z]{3,})\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(s) ||    // Mon DD
    /^(\d{1,2})\s+([a-z]{3,})(?:,?\s+(\d{4}))?$/.exec(s);        // DD Mon

  if (monthDayMatch) {
    let monthStr: string;
    let dayNum: number;

    if (/^[a-z]/.test(monthDayMatch[1])) {
      // First form: Mon DD
      monthStr = monthDayMatch[1];
      dayNum = parseInt(monthDayMatch[2], 10);
    } else {
      // Second form: DD Mon
      dayNum = parseInt(monthDayMatch[1], 10);
      monthStr = monthDayMatch[2];
    }

    const monthNum = monthOf(monthStr);
    if (!monthNum) return null;
    if (monthDayMatch[3]) {
      const exact = buildIso(Number(monthDayMatch[3]), monthNum, dayNum);
      return exact ? { date: exact, label: `${monthDayLabel(monthNum, dayNum)}, ${monthDayMatch[3]}` } : null;
    }

    const [todayYear] = todayIso.split('-').map(Number);
    let iso = buildIso(todayYear, monthNum, dayNum);
    if (!iso) return null; // invalid day for that month

    // If the resulting date is strictly before today → bump to next year
    if (iso < todayIso) {
      const nextYearIso = buildIso(todayYear + 1, monthNum, dayNum);
      if (!nextYearIso) return null;
      iso = nextYearIso;
    }

    const label = monthDayLabel(monthNum, dayNum);
    return { date: iso, label };
  }

  // ── ISO yyyy-mm-dd passthrough ────────────────────────────────────────────
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (isoMatch) {
    const year  = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day   = parseInt(isoMatch[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const iso = buildIso(year, month, day);
    if (!iso) return null;
    return { date: iso, label: iso };
  }

  return null;
}

/**
 * Derive the effective date for a task:
 *   1. Explicit `!date` ISO on the block wins.
 *   2. If the source object is a daily note (typeId matches `dailyTypeId`)
 *      AND its title is a valid ISO date → use that title.
 *   3. Otherwise null.
 */
export function effectiveTaskDate(
  explicit: string | null,
  source: { typeId: string; title: string },
  dailyTypeId: string | null,
): string | null {
  if (explicit != null) return explicit;
  if (
    dailyTypeId != null &&
    source.typeId === dailyTypeId &&
    /^\d{4}-\d{2}-\d{2}$/.test(source.title)
  ) {
    return source.title;
  }
  return null;
}
