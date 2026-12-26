import { useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { formatRule } from '../../lib/tasks/repeat';
import { todoBlock } from '../../lib/feed/todo';
import { newId } from '../../lib/db/ids';
import { shortDate } from '../../lib/date/day';
import { DueBadge } from '../ui/DueBadge';
import { showToast } from '../toast/toastStore';
import { parseTodoLine } from './todoLine';

interface Props {
  today: string;
  /** Told the id of each to-do added, so the list shows it whatever its place. */
  onAdded(taskId: string): void;
}

/** The last line of Today: type a to-do, ↵ writes it in today's Daily note and leaves the field ready for the next. */
export function AddTodo({ today, onAdded }: Props): ReactElement {
  const ws = useWorkspaceStoreApi();
  const [line, setLine] = useState('');
  const { text, date, time, rule } = parseTodoLine(line, today);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!text) return;
    const id = newId();
    setLine('');
    try {
      await ws.getState().captureBlock('today', text, todoBlock({ text, url: null, date, time, rule }, today, id));
      await ws.getState().loadTasks();
      onAdded(id);
      // A later day's to-do is not in this list: say where it went.
      if (date && date > today) showToast({ tone: 'done', text: `${text} · added for ${shortDate(date)}` });
    } catch (err) {
      setLine((now) => now || line);
      showToast({ tone: 'error', duration: null, text: `Couldn't add the to-do: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  return (
    <form className="home-add" onSubmit={(e) => void add(e)}>
      <Plus size={16} className="home-add__icon" aria-hidden="true" />
      <input
        className="home-add__input"
        data-home-add=""
        aria-label="Add a to-do"
        aria-description="Goes in today's note. End it with ! and a day, a time or a repeat, like !tomorrow 9am"
        placeholder="Add a to-do"
        value={line}
        onChange={(e) => setLine(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { if (line) setLine(''); else e.currentTarget.blur(); } }}
      />
      {date ? <DueBadge due={date} today={today} time={time} repeat={rule ? formatRule(rule) : null} /> : <span className="home-add__hint" aria-hidden="true">!tomorrow 9am sets the day</span>}
    </form>
  );
}
