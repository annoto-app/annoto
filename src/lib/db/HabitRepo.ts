import type { SqlClient } from './SqlClient';
import { nowIso } from './ids';
import { checkinKey } from '../habits/habits';

/** Daily habit check-ins: one row per (day, habit). Kept apart from daily notes
 *  so ticking a habit never creates (or keeps alive) an otherwise empty note. */
export interface HabitRepo {
  /** Every check-in as a `${day}:${habitId}` key. */
  allCheckins(): Promise<string[]>;
  setCheckin(dayIso: string, habitId: string, done: boolean): Promise<void>;
}

export function createHabitRepo(db: SqlClient): HabitRepo {
  return {
    async allCheckins() {
      const rows = await db.select<{ day: string; habit_id: string }>('SELECT day, habit_id FROM habit_checkins ORDER BY day');
      return rows.map((r) => checkinKey(r.day, r.habit_id));
    },
    async setCheckin(dayIso, habitId, done) {
      if (done) {
        await db.execute('INSERT OR IGNORE INTO habit_checkins (day, habit_id, created_at) VALUES (?, ?, ?)', [dayIso, habitId, nowIso()]);
      } else {
        await db.execute('DELETE FROM habit_checkins WHERE day = ? AND habit_id = ?', [dayIso, habitId]);
      }
    },
  };
}
