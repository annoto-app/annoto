import type { TaskItem } from './types';

/** The number beside Tasks, in the sidebar and on the page: what is open for today. All that is open from before would
 *  only grow, and says nothing about the day. */
export const todayTaskCount = (tasks: TaskItem[], today: string): number => tasks.filter((t) => t.state !== 'done' && t.date === today).length;
