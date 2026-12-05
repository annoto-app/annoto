import { useState, type CSSProperties } from 'react';
import { Flame } from 'lucide-react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { todayIso, shortDate } from '../../lib/date/day';
import { checkinKey, habitStreak, habitsForDay, habitWeek } from '../../lib/habits/habits';

interface Props {
  /** ISO date of the day being viewed; its dot is the check-in toggle. */
  dayIso: string;
}

/**
 * "Habits" — the habits the day's Daily Note template tracks (set in Manage
 * types → Daily Note → Templates). Each row: name, streak, and the seven days
 * ending on the viewed day; the last dot checks the habit in for that day.
 * Future days can't be checked. Renders nothing when the day tracks no habits.
 */
export function DayHabits({ dayIso }: Props): React.ReactElement | null {
  const set = useWorkspaceSelector((s) => s.objectTypes.find((t) => t.id === s.dailyNoteTypeId)?.templates);
  const done = useWorkspaceSelector((s) => s.habitCheckins);
  const setHabitCheckin = useWorkspaceSelector((s) => s.setHabitCheckin);
  // The habit checked last on this day: its dot fills, and if it completed the
  // day the streaks pop. An uncheck clears it.
  const [justDone, setJustDone] = useState<{ day: string; id: string } | null>(null);

  const habits = habitsForDay(set, dayIso);
  if (!set || habits.length === 0) return null;

  const today = todayIso();
  const isFuture = dayIso > today;
  const popId = justDone?.day === dayIso ? justDone.id : null;
  const allDone = habits.every((h) => done.has(checkinKey(dayIso, h.id)));
  const toggle = (id: string, checked: boolean) => {
    setJustDone(checked ? null : { day: dayIso, id });
    void setHabitCheckin(dayIso, id, !checked);
  };

  return (
    <section className="day-railsec" aria-label="Habits">
      <div className="day-railsec__h"><span className="day-railsec__lbl">Habits</span></div>
      <div className={popId && allDone ? 'day-habits day-habits--all' : 'day-habits'}>
        {habits.map((h, i) => {
          const checked = done.has(checkinKey(dayIso, h.id));
          const week = habitWeek(set, done, h.id, dayIso, today);
          const streak = habitStreak(set, done, h.id, dayIso, today);
          return (
            <div className="day-habit" key={h.id}>
              <span className="day-habit__name">{h.name}</span>
              <span className="day-habit__streak" role="img" aria-label={`Streak: ${streak}`} data-tooltip="Streak: scheduled days in a row" style={{ '--_i': i } as CSSProperties}>
                <Flame aria-hidden="true" /> {streak}
              </span>
              <span className="day-habit__dots">
                {week.slice(0, 6).map((state, i) => <span key={i} className="day-hdot" data-state={state} aria-hidden="true" />)}
                <button
                  type="button"
                  className={checked && popId === h.id ? 'day-hdot day-hdot--day day-hdot--just-done' : 'day-hdot day-hdot--day'}
                  data-state={week[6]}
                  aria-pressed={checked}
                  aria-label={`${h.name} — ${shortDate(dayIso)}`}
                  disabled={isFuture}
                  onClick={() => toggle(h.id, checked)}
                />
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
