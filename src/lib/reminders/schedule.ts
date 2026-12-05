// Which to-dos remind, and when. Built from the tasks index the store already keeps (loadTasks), so a reminder
// costs nothing per note: the list is the open to-dos that have a time, sorted by when they come due.
import type { TaskItem } from '../tasks/types';
import { formatDueLabel } from '../tasks/format';
import { dueMoment, isTime } from '../tasks/time';

export interface Reminder {
  /** One per to-do and due moment: a to-do moved to another time, or snoozed, reminds again. */
  key: string;
  taskId: string;
  objectId: string;
  text: string;
  sourceTitle: string;
  /** When it comes due, ms since the epoch. */
  at: number;
  /** The words for when it was due ('Today 9:00 AM'), for the notification. */
  due: string;
  /** What the notification says under the title, when not "when · where" (the Home's morning nudge). */
  body?: string;
}

/** A to-do snoozed from its notification: it reminds again at `at`, if it is still open then. */
export interface Snooze {
  taskId: string;
  at: number;
}

/** What one notification says: one to-do (with its ids, so a click opens it), or a summary of several. */
export interface ReminderNote {
  id: number;
  title: string;
  body: string;
  taskId?: string;
  objectId?: string;
}

const SUMMARY_NAMES = 3;

/** The reminders of the open to-dos with a date and a time, of `extra` ones made elsewhere (the Home's nudge), and
 *  of the snoozed ones still due, soonest first. */
export function remindersOf(tasks: readonly TaskItem[], snoozes: readonly Snooze[], today: string, extra: readonly Reminder[] = []): Reminder[] {
  const open = new Map(tasks.filter((t) => t.kind === 'todo' && t.state !== 'done').map((t) => [t.taskId, t]));
  const out: Reminder[] = [];
  for (const t of open.values()) {
    if (!t.date || !isTime(t.time)) continue;
    const at = dueMoment(t.date, t.time).getTime();
    out.push({ key: `${t.taskId}@${t.date}T${t.time}`, taskId: t.taskId, objectId: t.objectId, text: t.text, sourceTitle: t.sourceTitle, at, due: formatDueLabel(t.date, today, t.time) });
  }
  out.push(...extra);
  for (const s of snoozes) {
    const t = open.get(s.taskId);
    if (t) out.push({ key: `${t.taskId}@snooze:${s.at}`, taskId: t.taskId, objectId: t.objectId, text: t.text, sourceTitle: t.sourceTitle, at: s.at, due: 'Snoozed' });
    // An extra one snoozed comes back with what it says now; gone (nothing left to say), it stays quiet.
    const e = t ? undefined : extra.find((r) => r.taskId === s.taskId);
    if (e) out.push({ ...e, key: `${e.taskId}@snooze:${s.at}`, at: s.at, due: 'Snoozed' });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ponytail: FNV-1a to a positive 31-bit id; a clash only means one notification takes another's id.
function noteId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return (h >>> 1) || 1;
}

/** One notification for what came due: the to-do itself, or one summary for several (never a flood). */
export function noteFor(due: readonly Reminder[], missed: boolean): ReminderNote {
  if (due.length === 1) {
    const [r] = due;
    return { id: noteId(r.key), title: r.text, body: r.body ?? `${r.due} · ${r.sourceTitle}`, taskId: r.taskId, objectId: r.objectId };
  }
  const names = due.slice(0, SUMMARY_NAMES).map((r) => r.text);
  const more = due.length - names.length;
  return {
    id: noteId(due.map((r) => r.key).join('|')),
    title: missed ? `${due.length} reminders you missed` : `${due.length} reminders`,
    body: more > 0 ? `${names.join(', ')} and ${more} more` : names.join(', '),
  };
}
