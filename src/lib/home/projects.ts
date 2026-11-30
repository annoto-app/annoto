import type { AnnotoObject, ObjectType, PropertyDef } from '../../types/domain';
import type { FeedItem } from '../feed/types';
import { addDays, shortDate } from '../date/day';
import { extractRelations } from '../types/objectRelations';
import type { TaskItem } from '../tasks/types';
import type { Activity } from './types';
import { askProject, type ProjectRef } from './askProject';

/** Name of the text property that ties an Annoto Project to a ClickUp project slug. */
export const CLICKUP_PROJECT_PROP = 'ClickUp project';

const DAY_MS = 86_400_000;
const MOTION_DAYS = 14;
const MEETING_AHEAD_DAYS = 7;
const MAX_SIGNALS = 3;
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

export type ProjectGroup = 'work' | 'personal' | 'unsorted';

/** The project's most urgent open task: what to do next. */
export interface NextTask { key: string | null; text: string; note: string | null }

export interface ProjectRow {
  key: string;
  name: string;
  group: ProjectGroup;
  /** The Annoto project, when there is one (ClickUp-only rows have none). */
  objectId: string | null;
  clickup: FeedItem | null;
  signals: string[];
  /** What's next; null when the project has no open task. */
  next: NextTask | null;
  /** The one number the row shows: overdue when any, else open. */
  chip: { text: string; late: boolean } | null;
  /** Latest activity, shown when there is no next task. */
  detail: string | null;
  overdue: number;
  lastActivity: string;
  /** Open asks about this project, so its row can say who is waiting on it. */
  waiting: FeedItem[];
}

const isCount = (signal: string) => / (overdue|open)$/.test(signal);

function chipFor(overdue: number, open: number): ProjectRow['chip'] {
  if (overdue) return { text: `${overdue} overdue`, late: true };
  return open ? { text: `${open} open`, late: false } : null;
}

function dueNote(date: string | null, today: string): string | null {
  if (!date) return null;
  if (date < today) return `${daysBetween(date, today)}d late`;
  return date === today ? 'today' : shortDate(date);
}

/** Overdue first (oldest first), then by due date, undated last. */
function mostUrgent(tasks: TaskItem[]): TaskItem | undefined {
  return [...tasks].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))[0];
}

function clickupNext(item: FeedItem | null): NextTask | null {
  const top = item?.data.kind === 'project' ? item.data.topTasks[0] : undefined;
  return top ? { key: top.key, text: top.title, note: top.status } : null;
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The person's Project type: the type named "Project", any case. */
export function findProjectType(objectTypes: ObjectType[]): ObjectType | null {
  return objectTypes.find((t) => norm(t.name) === 'project') ?? null;
}

/** The label property whose choices include both Work and Personal. */
export function workPersonalDef(type: ObjectType): PropertyDef | null {
  return type.properties.find((d) => d.kind === 'label' && d.choices?.includes('Work') && d.choices.includes('Personal')) ?? null;
}

const latest = (...isos: (string | undefined)[]) => isos.filter((x): x is string => !!x).sort().pop() ?? '';
const daysSince = (iso: string, now: Date) => Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS);
const recent = (iso: string, now: Date) => iso !== '' && daysSince(iso, now) <= MOTION_DAYS;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

function meetingLabel(typeName: string, date: string, today: string): string {
  const ahead = daysBetween(today, date);
  if (ahead === 0) return `${typeName} today`;
  return `${typeName} ${ahead < MEETING_AHEAD_DAYS ? WEEKDAY.format(Date.parse(`${date}T00:00:00Z`)) : shortDate(date)}`;
}

interface Input {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  tasks: TaskItem[];
  activity: Activity | null;
  feed: FeedItem[];
  dailyNoteTypeId: string | null;
  today: string;
  now: Date;
}

/**
 * "Projects in motion" (LifeOS spec §4.4): the person's Annoto Projects with activity in
 * the last 14 days, open tasks or a meeting, merged with the ClickUp projects the AI sent.
 */
export function projectsInMotion(input: Input): ProjectRow[] {
  const { objects, objectTypes, tasks, feed, dailyNoteTypeId, today, now } = input;
  const activity = input.activity ?? { docUpdatedAt: {}, links: [] };
  const typeById = new Map(objectTypes.map((t) => [t.id, t]));
  const byId = new Map(objects.map((o) => [o.id, o]));
  const editedAt = (o: AnnotoObject) => latest(o.updatedAt, activity.docUpdatedAt[o.id]);
  const projectType = findProjectType(objectTypes);
  const wpDef = projectType ? workPersonalDef(projectType) : null;
  const slugDef = projectType?.properties.find((d) => d.name === CLICKUP_PROJECT_PROP);

  const clickups = feed.filter((i) => i.status === 'open' && i.data.kind === 'project');
  const asks = feed
    .filter((i) => i.status === 'open' && i.data.kind === 'ask')
    .map((item) => ({ item, ref: askProject(item, feed) }))
    .filter((a): a is { item: FeedItem; ref: ProjectRef } => a.ref !== null);
  const waitingOn = (name: string, ...slugs: (string | null | undefined)[]) =>
    asks.filter(({ ref }) => norm(ref.name) === norm(name) || (ref.id !== null && slugs.includes(ref.id))).map((a) => a.item);
  const used = new Set<string>();
  const rows: ProjectRow[] = [];

  for (const p of projectType ? objects.filter((o) => o.typeId === projectType.id) : []) {
    const slug = slugDef ? p.properties?.[slugDef.id] : undefined;
    const clickup = clickups.find((c) => !used.has(c.id) && (c.externalId === slug || norm(c.title) === norm(p.title))) ?? null;
    if (clickup) used.add(clickup.id);
    const counts = clickup?.data.kind === 'project' ? clickup.data : { openCount: 0, overdueCount: 0 };

    // Todos in its document, and task objects it embeds (a promoted todo becomes its own object).
    const embedded = new Set(activity.links.filter((l) => l.sourceObjectId === p.id).map((l) => l.targetObjectId));
    const open = tasks.filter((t) => t.state !== 'done' && (t.objectId === p.id || (t.kind === 'object' && embedded.has(t.objectId))));
    const overdue = open.filter((t) => t.date !== null && t.date < today).length + counts.overdueCount;
    const openCount = open.length + counts.openCount;

    const linker = activity.links
      .filter((l) => l.targetObjectId === p.id)
      .map((l) => byId.get(l.sourceObjectId))
      .filter((o): o is AnnotoObject => o !== undefined)
      .sort((a, b) => editedAt(b).localeCompare(editedAt(a)))[0];
    const meetings = objects
      .filter((o) => o.typeId !== dailyNoteTypeId && o.typeId !== projectType?.id)
      .flatMap((o) => {
        const defs = typeById.get(o.typeId)?.properties ?? [];
        if (!extractRelations(defs, o.properties).some((e) => e.targetId === p.id)) return [];
        const date = defs.filter((d) => d.kind === 'date').map((d) => o.properties?.[d.id]).find((v): v is string => typeof v === 'string');
        return date && date >= addDays(today, -MOTION_DAYS) && date <= addDays(today, MEETING_AHEAD_DAYS) ? [{ o, date }] : [];
      });
    const upcoming = meetings.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];

    const edited = editedAt(p);
    const linkerEdited = linker ? editedAt(linker) : '';
    const waiting = waitingOn(p.title, typeof slug === 'string' ? slug : null, clickup?.externalId);
    if (!recent(edited, now) && !recent(linkerEdited, now) && meetings.length === 0 && open.length === 0 && !clickup && waiting.length === 0) continue;

    const signals: string[] = [];
    if (overdue) signals.push(`${overdue} overdue`);
    if (openCount) signals.push(`${openCount} open`);
    if (upcoming) signals.push(meetingLabel(typeById.get(upcoming.o.typeId)?.name ?? 'Meeting', upcoming.date, today));
    if (linker && recent(linkerEdited, now)) {
      const where = linker.typeId === dailyNoteTypeId ? 'daily' : (typeById.get(linker.typeId)?.name ?? 'note').toLowerCase();
      const d = daysSince(linkerEdited, now);
      signals.push(`mentioned in ${where} ${d === 0 ? 'today' : `${d}d ago`}`);
    }
    if (recent(edited, now)) {
      const d = daysSince(edited, now);
      signals.push(d === 0 ? 'edited today' : `edited ${d} ${d === 1 ? 'day' : 'days'} ago`);
    }

    const urgent = mostUrgent(open);
    const next = urgent ? { key: null, text: urgent.text || 'Untitled', note: dueNote(urgent.date, today) } : clickupNext(clickup);
    const label = wpDef ? p.properties?.[wpDef.id] : undefined;
    // A project linked to ClickUp is work even when its label is unset.
    const group: ProjectGroup = label === 'Work' ? 'work' : label === 'Personal' ? 'personal' : clickup ? 'work' : 'unsorted';
    rows.push({
      key: p.id, name: p.title.trim(), group, objectId: p.id, clickup, signals: signals.slice(0, MAX_SIGNALS),
      next, chip: chipFor(overdue, openCount), detail: next ? null : signals.find((s) => !isCount(s)) ?? null,
      overdue, lastActivity: latest(edited, linkerEdited, clickup?.lastActivityAt), waiting,
    });
  }

  for (const c of clickups) {
    if (used.has(c.id) || c.data.kind !== 'project') continue;
    const signals = [c.data.overdueCount ? `${c.data.overdueCount} overdue` : '', c.data.openCount ? `${c.data.openCount} open` : ''].filter(Boolean);
    rows.push({
      key: `clickup:${c.externalId}`, name: c.title, group: 'work', objectId: null, clickup: c, signals,
      next: clickupNext(c), chip: chipFor(c.data.overdueCount, c.data.openCount), detail: null,
      overdue: c.data.overdueCount, lastActivity: c.lastActivityAt, waiting: waitingOn(c.title, c.externalId),
    });
  }

  const GROUP_ORDER: Record<ProjectGroup, number> = { work: 0, personal: 1, unsorted: 2 };
  return rows.sort((a, b) =>
    GROUP_ORDER[a.group] - GROUP_ORDER[b.group]
    || Number(b.overdue > 0) - Number(a.overdue > 0)
    || b.lastActivity.localeCompare(a.lastActivity));
}
