import { useEffect, useState } from 'react';
import { todayIso, msUntilNextMidnight } from '../lib/date/day';

// Returns the host's local calendar day as ISO 'yyyy-mm-dd', kept fresh across
// the day boundary. A single timer is scheduled to fire at the next local
// midnight (re-armed each day); a visibilitychange backstop catches the case
// where the tab was backgrounded/asleep across midnight and the timer was
// throttled. Without this, a long-lived view (e.g. the calendar) would keep
// highlighting yesterday after midnight.
export function useToday(): string {
  const [today, setToday] = useState<string>(todayIso);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const refresh = () => setToday(todayIso());

    const arm = () => {
      timer = setTimeout(() => {
        refresh();
        arm(); // schedule the following midnight
      }, msUntilNextMidnight());
    };
    arm();

    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return today;
}
