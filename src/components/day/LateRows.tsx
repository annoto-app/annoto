import type { ReactElement, ReactNode } from 'react';
import { Sun, X } from 'lucide-react';
import { objectLabel } from '../../lib/objectLabel';
import type { DayLine } from '../../lib/tasks/dayLines';
import { lateText } from '../../lib/tasks/late';
import { underTopic } from '../../lib/tasks/topics';
import type { TaskItem } from '../../lib/tasks/types';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useTodoActions } from '../calendar/useTodoActions';
import { keepRowFocus } from '../home/rowFocus';
import { undoToast } from '../home/undoToast';
import { IconButton } from '../ui/IconButton';
import { TriCheckbox } from '../ui/TriCheckbox';
import { DayRow } from './DayRows';

interface Ticking {
  /** Just ticked, on their way out. */
  leaving: ReadonlySet<string>;
  onTick(taskId: string): void;
}

interface TodoRowProps extends Ticking {
  task: TaskItem;
  /** What it is about, not said again in its text. */
  topic?: string;
  about?: ReactNode;
  tools?: ReactNode;
}

/** A to-do of another note, with its box; a click on its text opens it where it was written. */
export function TodoRow({ task, topic = '', about, tools, leaving, onTick }: TodoRowProps): ReactElement {
  const state = useWorkspaceSelector((s) => s.tasks.find((x) => x.taskId === task.taskId)?.state) ?? task.state;
  const { open } = useTodoActions();
  const text = underTopic(task.text, topic) || 'Untitled';
  return (
    <DayRow box={<TriCheckbox state={state} ariaLabel={text} onCycle={() => onTick(task.taskId)} />} text={text} about={about}
      done={state === 'done'} leaving={state === 'done' && leaving.has(task.taskId)} tools={tools} onOpen={() => open(task)} />
  );
}

interface LateRowsProps extends Ticking {
  today: string;
  lines: DayLine[];
  /** Not today: out of sight until tomorrow. */
  onAway(taskId: string): void;
}

/** The few overdue to-dos of the day (useDayLines), each with its topic and how late it is: in today's note and on the Home. */
export function LateRows({ today, lines, onAway, ...ticking }: LateRowsProps): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const ws = useWorkspaceStoreApi();
  const doToday = (t: TaskItem) => keepRowFocus(async () => {
    const { back } = await ws.getState().editTasks([{ taskId: t.taskId, date: today }]);
    // Empty: the change failed, and the workspace says why.
    if (back.length > 0) undoToast(`${t.text} · moved to today`, () => void ws.getState().editTasks(back));
  });
  return (
    <>
      {lines.map(({ task: t, topicId }) => {
        const topic = topicId === null || (topicId === t.objectId && t.kind === 'object') ? '' : objectLabel(objects.find((o) => o.id === topicId)?.title ?? '');
        return (
          <TodoRow key={t.taskId} task={t} topic={topic} {...ticking}
            about={<>{topic ? <span>{topic}</span> : null}<span className="late">{lateText(t.date!, today)}</span></>}
            tools={<>
              <IconButton size="sm" label="Do it today" aria-description={t.text} onClick={() => void doToday(t)}><Sun /></IconButton>
              <IconButton size="sm" label="Not today" aria-description={t.text} onClick={() => void keepRowFocus(async () => onAway(t.taskId))}><X /></IconButton>
            </>} />
        );
      })}
    </>
  );
}
