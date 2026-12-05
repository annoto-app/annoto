// The reminder clock. It holds the sorted reminders (schedule.ts) and one timer to the next of them; nothing reads
// the notes. It remembers, on this device, up to when reminders were handled: what came due while Annoto was closed
// is told once at start, in one summary.
import type { TaskItem } from '../tasks/types';
import { todayIso } from '../date/day';
import { noteFor, remindersOf, type Reminder, type ReminderNote, type Snooze } from './schedule';

const HANDLED_KEY = 'annoto.reminders.handledUntil';
const SNOOZES_KEY = 'annoto.reminders.snoozes';
/** Longest wait between two looks at the clock. A computer asleep stops timers on some systems; this bounds how
 *  late a reminder is told after it wakes. ponytail: one look a minute reads the head of a short sorted list. */
const MAX_WAIT_MS = 60_000;
/** Told this late or later, a reminder counts as missed (the computer slept, Annoto was closed). */
const LATE_MS = 2 * 60_000;
const MINUTE_MS = 60_000;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export interface SchedulerDeps {
  notify: (note: ReminderNote) => void;
  storage: Store;
  now?: () => number;
  today?: () => string;
  /** Reminders on: off, nothing is told and nothing piles up to tell later. */
  enabled?: boolean;
  /** Each time the next reminder to come changes (null: none). The first-use explanation listens. */
  onNext?: (next: Reminder | null) => void;
}

export interface ReminderScheduler {
  /** The tasks index changed (loadTasks): build the reminders again. The first call tells what was missed. */
  setTasks: (tasks: readonly TaskItem[]) => void;
  /** Reminders made elsewhere (the Home's morning nudge, lib/reminders/homeNudge.ts), told like the to-dos'. */
  setExtra: (extra: readonly Reminder[]) => void;
  /** The to-do reminds again `minutes` from now, if it is still open then (a notification's Snooze). */
  snooze: (taskId: string, minutes: number) => void;
  setEnabled: (on: boolean) => void;
  stop: () => void;
}

function readJson<T>(storage: Store, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(storage: Store, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // ponytail: storage refused (full, private mode): reminders still work until Annoto closes.
  }
}

const validSnooze = (s: unknown): s is Snooze =>
  typeof s === 'object' && s !== null && typeof (s as Snooze).taskId === 'string' && Number.isFinite((s as Snooze).at);

export function createReminderScheduler(deps: SchedulerDeps): ReminderScheduler {
  const now = deps.now ?? Date.now;
  const today = deps.today ?? todayIso;
  let enabled = deps.enabled ?? true;
  let tasks: readonly TaskItem[] = [];
  let extra: readonly Reminder[] = [];
  let reminders: Reminder[] = [];
  /** The reminders as of the last look: only these may be told live. One that turns up already past (a time typed
   *  in the past, a late sync) stays quiet; at start, everything in the window was missed. */
  let known = new Set<string>();
  let started = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastNext: string | null = null;
  const stored = readJson<unknown>(deps.storage, HANDLED_KEY, null);
  let handledUntil: number | null = typeof stored === 'number' && Number.isFinite(stored) ? stored : null;
  let snoozes: Snooze[] = (readJson<unknown[]>(deps.storage, SNOOZES_KEY, []) ?? []).filter(validSnooze);

  function rebuild(): void {
    reminders = remindersOf(tasks, snoozes, today(), extra);
  }

  function look(catchUp: boolean): void {
    const t = now();
    // The very first look on this device has nothing missed: every past time was before reminders existed.
    const from = handledUntil ?? t;
    const due = reminders.filter((r) => r.at > from && r.at <= t && (catchUp || known.has(r.key)));
    if (enabled && due.length > 0) {
      try {
        deps.notify(noteFor(due, catchUp || due.some((r) => t - r.at >= LATE_MS)));
      } catch (e) {
        console.warn('Annoto could not show a reminder.', e);
      }
    }
    handledUntil = t;
    write(deps.storage, HANDLED_KEY, t);
    // Told snoozes are done with.
    const left = snoozes.filter((s) => s.at > t);
    if (left.length !== snoozes.length) {
      snoozes = left;
      write(deps.storage, SNOOZES_KEY, snoozes);
    }
    known = new Set(reminders.map((r) => r.key));
    arm(t);
  }

  function arm(t: number): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const next = reminders.find((r) => r.at > t) ?? null;
    if (next?.key !== lastNext) {
      lastNext = next?.key ?? null;
      deps.onNext?.(enabled ? next : null);
    }
    if (!enabled || !next) return;
    timer = setTimeout(() => look(false), Math.min(next.at - t, MAX_WAIT_MS));
  }

  return {
    setTasks(next) {
      tasks = next;
      rebuild();
      look(!started);
      started = true;
    },
    setExtra(next) {
      extra = next;
      rebuild();
      // Before the tasks arrive, nothing is told: the first setTasks tells what was missed, these included.
      if (started) look(false);
    },
    snooze(taskId, minutes) {
      snoozes = [...snoozes.filter((s) => s.taskId !== taskId), { taskId, at: now() + minutes * MINUTE_MS }];
      write(deps.storage, SNOOZES_KEY, snoozes);
      rebuild();
      look(false);
    },
    setEnabled(on) {
      enabled = on;
      lastNext = null;
      // Turned on again: what came due while off stays untold.
      known = new Set();
      look(false);
    },
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
