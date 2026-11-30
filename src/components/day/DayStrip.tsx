import { addDays } from '../../lib/date/day';
import { IconButton } from '../ui/IconButton';
import { ChevronLeft, ChevronRight } from '../../lib/icons/ui';

interface Props {
  /** The focused day, ISO 'yyyy-mm-dd'. */
  date: string;
  /** Navigate to a given ISO day. */
  onSelectDay: (iso: string) => void;
}

/**
 * Kit `.kit-daystrip` — a ±2-day strip with the focused day highlighted,
 * flanked by previous/next nav. Lives in the daily-view content header, beside the date title.
 */
export function DayStrip({ date, onSelectDay }: Props) {
  const days = [-2, -1, 0, 1, 2].map((offset) => {
    const iso = addDays(date, offset);
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return {
      offset,
      iso,
      weekday: new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(dt),
      num: d,
    };
  });

  return (
    <>
      <IconButton label="Previous day" onClick={() => onSelectDay(addDays(date, -1))}>
        <ChevronLeft size={16} />
      </IconButton>
      <div className="app-daystrip" role="group" aria-label="Nearby days">
        {days.map((x) => (
          <button
            key={x.iso}
            type="button"
            className={`app-day ${x.offset === 0 ? 'today' : ''}`}
            aria-current={x.offset === 0 ? 'date' : undefined}
            onClick={() => onSelectDay(x.iso)}
          >
            <span className="app-day__w">{x.weekday}</span>
            <span className="app-day__n">{x.num}</span>
          </button>
        ))}
      </div>
      <IconButton label="Next day" onClick={() => onSelectDay(addDays(date, 1))}>
        <ChevronRight size={16} />
      </IconButton>
    </>
  );
}
