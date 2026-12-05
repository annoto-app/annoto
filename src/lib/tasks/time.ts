// A to-do's time of day: 'HH:MM', 24-hour, the device's local time (a 9:00 to-do reminds at 9:00 wherever you are).
// Typed as '9am', '9:30', '21:00', '9.30pm', 'at 9' or 'noon' after a date: '!tomorrow 9am'.

/** 'HH:MM', 24-hour. */
export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TYPED = /^(?:(at)\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a|p)?$/;
const MAX_TIME_TOKENS = 3; // 'at 9 pm'
const NOON = '12:00';
const pad = (n: number): string => String(n).padStart(2, '0');

export const isTime = (value: unknown): value is string => typeof value === 'string' && TIME_RE.test(value);

/**
 * The time in `text`, or null. A bare number is not a time ('Dec 3' is a date): it needs am/pm, minutes or 'at'.
 */
export function parseTimeText(text: string): string | null {
  const s = text.trim().toLowerCase();
  if (s === 'noon' || s === 'at noon') return NOON;
  const m = TYPED.exec(s);
  if (!m) return null;
  const [, at, hourText, minuteText, meridiem] = m;
  if (!at && minuteText === undefined && !meridiem) return null;
  let hour = Number(hourText);
  const minute = minuteText === undefined ? 0 : Number(minuteText);
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem.startsWith('p') ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return `${pad(hour)}:${pad(minute)}`;
}

/** The query with a time at its end taken off: 'tomorrow at 9am' → 'tomorrow' and '09:00'. */
export function splitTime(query: string): { rest: string; time: string | null } {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  for (let k = Math.min(MAX_TIME_TOKENS, tokens.length); k > 0; k--) {
    const time = parseTimeText(tokens.slice(-k).join(' '));
    if (time) return { rest: tokens.slice(0, -k).join(' '), time };
  }
  return { rest: query, time: null };
}

/** '9:00 AM' or '09:00', as this computer shows times. */
export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** The moment a to-do with day `date` ('yyyy-mm-dd') and `time` comes due, on this computer's clock. */
export function dueMoment(date: string, time: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi);
}
