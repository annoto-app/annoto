import { isLate, newestFirst } from './late';
import { namedIn, topicOf, type TopicIndex } from './topics';
import type { TaskItem } from './types';

/*
 * The few overdue to-dos in sight on a day, in place of all of them: at most three, one a topic. They are chosen once
 * (chooseLines) and kept: one done, moved or sent away leaves its place empty, so the list ends.
 */

export const MAX_LINES = 3;

export interface DayMeeting { title: string; /** 'HH:MM' */ time: string; personIds: string[] }

export interface ChooseRequest {
  tasks: TaskItem[];
  today: string;
  index: TopicIndex;
  /** Today's meetings still to come. */
  meetings: DayMeeting[];
}

/** What is in progress, what is about a meeting today, and what slipped last take turns, so none hides the others. */
export function chooseLines({ tasks, today, index, meetings }: ChooseRequest): string[] {
  // Today's own note already shows what is written in it.
  const late = tasks.filter((t) => isLate(t, today) && !(t.sourceTypeId === index.dailyTypeId && t.sourceTitle >= today)).sort(newestFirst);
  const topics = new Map(late.map((t) => [t.taskId, topicOf(t, index)]));
  const met = [...meetings].sort((a, b) => a.time.localeCompare(b.time)).flatMap((m) => [...m.personIds, ...namedIn(m.title, index)]);

  const doing = late.filter((t) => t.kind === 'todo' && t.state === 'doing');
  const about = met.flatMap((id) => late.filter((t) => topics.get(t.taskId) === id));

  const chosen: string[] = [];
  const isTaken = (t: TaskItem) => chosen.some((id) => id === t.taskId || (topics.get(id) !== null && topics.get(id) === topics.get(t.taskId)));
  for (let turn = 0; turn < MAX_LINES; turn++) {
    for (const lane of [doing, about, late]) {
      const next = chosen.length < MAX_LINES ? lane.find((t) => !isTaken(t)) : undefined;
      if (next) chosen.push(next.taskId);
    }
  }
  return chosen;
}

export interface DayLine { topicId: string | null; task: TaskItem }

/** The chosen ones still overdue and not sent away, the latest to slip first, each with what it is about by now. */
export function liveLines(chosen: readonly string[], away: readonly string[], tasks: TaskItem[], today: string, index: TopicIndex): DayLine[] {
  const wanted = new Set(chosen.filter((id) => !away.includes(id)));
  return tasks.filter((t) => wanted.has(t.taskId) && isLate(t, today)).sort(newestFirst).map((task) => ({ topicId: topicOf(task, index), task }));
}
