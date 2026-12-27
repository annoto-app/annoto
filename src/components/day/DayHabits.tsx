import { useState, type CSSProperties } from 'react';
import { Flame } from 'lucide-react';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { addDays, todayIso, shortDate } from '../../lib/date/day';
import { showToast } from '../toast/toastStore';
import { checkinKey, habitStreak, habitsForDay, habitWeek, type HabitDay } from '../../lib/habits/habits';
import type { Habit } from '../../types/domain';

interface Props {
  /** ISO date of the day being viewed: the last of the seven dots. */
  dayIso: string;
}

/**
 * "Habits" — the habits the day's Daily Note template tracks (set in Manage
 * types → Daily Note → Templates). Each row: name, streak, and the seven days
 * ending on the viewed day. Every dot of a tracked day marks or unmarks it, so a
 * habit can be marked late without opening that day: check-ins live apart from
 * the notes. Future days can't be checked. Renders nothing when the day tracks
 * no habits.
 */
export function DayHabits({ dayIso }: Props): React.ReactElement | null {
  const set = useWorkspaceSelector((s) => s.objectTypes.find((t) => t.id === s.dailyNoteTypeId)?.templates);
  const done = useWorkspaceSelector((s) => s.habitCheckins);
  const setHabitCheckin = useWorkspaceSelector((s) => s.setHabitCheckin);
  const ws = useWorkspaceStoreApi();
  // The dot checked last fills, and if it completed the viewed day the streaks
  // pop. An uncheck clears it.
  const [justDone, setJustDone] = useState<{ day: string; id: string } | null>(null);

  const habits = habitsForDay(set, dayIso);
  if (!set || habits.length === 0) return null;

  const today = todayIso();
  const popId = justDone?.day === dayIso ? justDone.id : null;
  const allDone = habits.every((h) => done.has(checkinKey(dayIso, h.id)));
  const toggle = async (habit: Habit, day: string, checked: boolean) => {
    setJustDone(checked ? null : { day, id: habit.id });
    await setHabitCheckin(day, habit.id, !checked);
    const { error } = ws.getState();
    if (error) showToast({ key: 'habit-failed', tone: 'error', text: `Couldn't save “${habit.name}” for ${shortDate(day)}. ${error}` });
  };

  /** A day the habit isn't tracked on is only a mark; any other is its check-in. */
  const dot = (habit: Habit, state: HabitDay, day: string) => {
    if (state === 'off' && day !== dayIso) return <span key={day} className="day-hdot" data-state={state} aria-hidden="true" />;
    const checked = done.has(checkinKey(day, habit.id));
    const label = `${habit.name}, ${shortDate(day)}: ${checked ? 'done' : 'not done'}`;
    const just = checked && justDone?.day === day && justDone.id === habit.id;
    return (
      <button
        key={day}
        type="button"
        className={just ? 'day-hdot day-hdot--day day-hdot--just-done' : 'day-hdot day-hdot--day'}
        data-state={state}
        aria-pressed={checked}
        aria-label={label}
        data-tooltip={label}
        disabled={day > today}
        onClick={() => void toggle(habit, day, checked)}
      />
    );
  };

  return (
    <section className="day-railsec" aria-label="Habits">
      <div className="day-railsec__h"><span className="day-railsec__lbl">Habits</span></div>
      <div className={popId && allDone ? 'day-habits day-habits--all' : 'day-habits'}>
        {habits.map((h, i) => {
          const week = habitWeek(set, done, h.id, dayIso, today);
          const streak = habitStreak(set, done, h.id, dayIso, today);
          return (
            <div className="day-habit" key={h.id}>
              <span className="day-habit__name">{h.name}</span>
              <span className="day-habit__streak" role="img" aria-label={`Streak: ${streak}`} data-tooltip="Streak: scheduled days in a row" style={{ '--_i': i } as CSSProperties}>
                <Flame aria-hidden="true" /> {streak}
              </span>
              <span className="day-habit__dots">
                {week.map((state, back) => dot(h, state, addDays(dayIso, back - 6)))}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
