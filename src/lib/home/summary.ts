const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Where a part of the summary leads: the day's note (meetings, events), or a list on the page. */
export interface SummaryPart { text: string; opens: 'day' | 'today' | 'waiting' }

/**
 * The Home's one-sentence day (LifeOS spec §4.1) as parts, so each can link to where it is
 * listed; zero parts are left out. With timed meetings today they replace the events, with
 * the next start (calendar spec 2026-10-19 §4.3).
 */
export function summaryParts(c: {
  events: number;
  /** Meetings not over yet; `met`: some of today's are, so the count says what is left. */
  meetings?: number; met?: boolean; nextAt?: string | null; tasks: number; overdue: number; people: number;
  /** Promises of yours (lib/home/promises) due today or before, and how many of those are late. */
  promises?: number; latePromises?: number;
}): SummaryPart[] {
  const parts: SummaryPart[] = [];
  if (c.meetings) parts.push({ text: count(c.meetings, 'meeting', 'meetings') + (c.met ? ' left' : '') + (c.nextAt ? ` (next at ${c.nextAt})` : ''), opens: 'day' });
  else if (c.events) parts.push({ text: count(c.events, 'event', 'events'), opens: 'day' });
  if (c.tasks) parts.push({ text: count(c.tasks, 'task', 'tasks') + (c.overdue ? ` (${c.overdue} overdue)` : ''), opens: 'today' });
  if (c.promises) parts.push({ text: `${count(c.promises, 'promise', 'promises')} due${c.latePromises ? ` (${c.latePromises} late)` : ' today'}`, opens: 'waiting' });
  if (c.people) parts.push({ text: `${count(c.people, 'person', 'people')} waiting on you`, opens: 'waiting' });
  return parts;
}

/** The sentence for a day with nothing in it, or (`met`) nothing left after its meetings. False `calendars`: calendars are
 *  not read (the web app), so it says nothing about meetings. */
export function emptyDay(calendars = true, met = false): string {
  if (met) return 'Nothing left for today and nobody waiting.';
  return calendars ? 'Nothing scheduled and nobody waiting.' : 'Nothing in your notes for today and nobody waiting.';
}

/** What goes before part `i` of `n`: nothing, a comma, or "and" before the last. */
export function joiner(i: number, n: number): string {
  if (i === 0) return '';
  return i === n - 1 ? ' and ' : ', ';
}

/** The whole sentence as text, e.g. "2 events, 5 tasks (2 overdue) and 4 people waiting on you." */
export function homeSummary(c: Parameters<typeof summaryParts>[0] & { calendars?: boolean }): string {
  const parts = summaryParts(c);
  if (parts.length === 0) return emptyDay(c.calendars, c.met);
  return `${parts.map((p, i) => joiner(i, parts.length) + p.text).join('')}.`;
}
