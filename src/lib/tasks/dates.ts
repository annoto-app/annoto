import { addDays } from '../date/day';

// ── Constants ──────────────────────────────────────────────────────────────

const MONTH_ABBR: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4,  may: 5,  jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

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
 *   today · tomorrow · next week (+7d)
 *   weekday names (Monday … Sunday) — NEVER today; same weekday → +7
 *   Mon DD / DD Mon   (3-letter month; past date → next year)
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
    /^([a-z]{3})\s+(\d{1,2})$/.exec(s) ||    // Mon DD
    /^(\d{1,2})\s+([a-z]{3})$/.exec(s);        // DD Mon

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

    const monthNum = MONTH_ABBR[monthStr];
    if (!monthNum) return null;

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
