import type { FeedItem } from '../feed/types';

/** A project an ask is about: its slug when known, and its name as the person writes it. */
export interface ProjectRef { id: string | null; name: string }

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The project an ask is about: the one the AI named, else the project of a ClickUp task the
 * ask mentions (a task item's project, or a project whose top tasks hold the ref).
 */
export function askProject(ask: FeedItem, feed: FeedItem[]): ProjectRef | null {
  if (ask.data.kind !== 'ask') return null;
  const projects = feed.filter((i) => i.data.kind === 'project');
  const resolve = (id: string | null, name: string | null): ProjectRef | null => {
    const known = projects.find((p) => (id !== null && p.externalId === id) || (name !== null && norm(p.title) === norm(name)));
    if (known) return { id: known.externalId, name: known.title };
    return name || id ? { id, name: (name ?? id)! } : null;
  };

  const named = resolve(ask.data.projectId, ask.data.projectName);
  if (named) return named;
  for (const ref of ask.data.related) {
    const task = feed.find((i) => i.data.kind === 'task' && i.data.key === ref);
    const viaTask = task?.data.kind === 'task' ? resolve(task.data.projectId, task.data.projectName) : null;
    if (viaTask) return viaTask;
    const holder = projects.find((p) => p.data.kind === 'project' && p.data.topTasks.some((t) => t.key === ref));
    if (holder) return { id: holder.externalId, name: holder.title };
  }
  return null;
}
