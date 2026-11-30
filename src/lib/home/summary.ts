const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The Home's one-sentence day (LifeOS spec §4.1); zero parts are left out. With timed meetings
 * today they replace the events, with the next start (calendar spec 2026-10-19 §4.3).
 */
export function homeSummary(c: {
  events: number; meetings?: number; nextAt?: string | null; tasks: number; overdue: number; people: number;
  /** False where calendars are not read (the web app): an empty day then says nothing about meetings. */
  calendars?: boolean;
}): string {
  const parts: string[] = [];
  if (c.meetings) parts.push(count(c.meetings, 'meeting', 'meetings') + (c.nextAt ? ` (next at ${c.nextAt})` : ''));
  else if (c.events) parts.push(count(c.events, 'event', 'events'));
  if (c.tasks) parts.push(count(c.tasks, 'task', 'tasks') + (c.overdue ? ` (${c.overdue} overdue)` : ''));
  if (c.people) parts.push(`${count(c.people, 'person', 'people')} waiting on you`);
  if (parts.length === 0) return c.calendars === false ? 'Nothing in your notes for today and nobody waiting.' : 'Nothing scheduled and nobody waiting.';
  const last = parts[parts.length - 1];
  return `${parts.length === 1 ? last : `${parts.slice(0, -1).join(', ')} and ${last}`}.`;
}
