import type { AnnotoObject, ObjectType, PropertyDef } from '../../types/domain';
import type { FeedItem } from '../feed/types';
import { addDays, shortDate } from '../date/day';
import { extractRelations } from '../types/objectRelations';
import type { TaskItem } from '../tasks/types';
import type { Activity } from './types';
import { askProject, type ProjectRef } from './askProject';
import { isSnoozed } from '../feed/snooze';
import type { AiAccount } from '../ai/client';
import { roleNames, roleOf } from './roles';

/** Name of the text property that ties an Annoto Project to a ClickUp project slug. */
export const CLICKUP_PROJECT_PROP = 'ClickUp project';

const DAY_MS = 86_400_000;
const MOTION_DAYS = 14;
const MEETING_AHEAD_DAYS = 7;
const MAX_SIGNALS = 3;
/** Over the projects that say nothing of what they are for. */
const UNSORTED = 'Unsorted';
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

/** The project's most urgent open task: what to do next. */
export interface NextTask { key: string | null; text: string; note: string | null }

export interface ProjectRow {
  key: string;
  name: string;
  /** Its heading: Work, Personal, another role of the person's accounts, or Unsorted. */
  group: string;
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
  /** Whose role a tracker's project goes under. */
  accounts?: readonly AiAccount[];
  dailyNoteTypeId: string | null;
  today: string;
  now: Date;
}

interface Meeting { o: AnnotoObject; date: string }

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

/** Links both ways, open tasks by object (with their input order) and dated objects by the objects they relate to. */
function indexWorkspace({ objects, tasks, activity, dailyNoteTypeId, today }: Input, projectType: ObjectType | null, typeById: Map<string, ObjectType>) {
  const linksFrom = new Map<string, string[]>();
  const linksTo = new Map<string, string[]>();
  for (const l of activity?.links ?? []) {
    push(linksFrom, l.sourceObjectId, l.targetObjectId);
    push(linksTo, l.targetObjectId, l.sourceObjectId);
  }
  const openTasks = new Map<string, { task: TaskItem; at: number }[]>();
  tasks.forEach((task, at) => { if (task.state !== 'done') push(openTasks, task.objectId, { task, at }); });

  const from = addDays(today, -MOTION_DAYS);
  const to = addDays(today, MEETING_AHEAD_DAYS);
  const meetingsOf = new Map<string, Meeting[]>();
  for (const o of objects) {
    if (o.typeId === dailyNoteTypeId || o.typeId === projectType?.id) continue;
    const defs = typeById.get(o.typeId)?.properties ?? [];
    const date = defs.filter((d) => d.kind === 'date').map((d) => o.properties?.[d.id]).find((v): v is string => typeof v === 'string');
    if (!date || date < from || date > to) continue;
    for (const target of new Set(extractRelations(defs, o.properties).map((e) => e.targetId))) push(meetingsOf, target, { o, date });
  }
  return { linksFrom, linksTo, openTasks, meetingsOf };
}

/** Those with something overdue first, then the latest to move. */
export const byPressing = (a: ProjectRow, b: ProjectRow): number =>
  Number(b.overdue > 0) - Number(a.overdue > 0) || b.lastActivity.localeCompare(a.lastActivity);

/**
 * "Projects in motion" (LifeOS spec §4.4): the person's Annoto Projects with activity in
 * the last 14 days, open tasks or a meeting, merged with the ClickUp projects the AI sent.
 */
export function projectsInMotion(input: Input): ProjectRow[] {
  const { objects, objectTypes, feed, accounts = [], dailyNoteTypeId, today, now } = input;
  const groups = [...roleNames(accounts).filter((r) => r !== UNSORTED), UNSORTED];
  // A tracker is for work until its account says otherwise.
  const trackerGroup = (c: FeedItem) => roleOf(c.source, accounts) ?? 'Work';
  const activity = input.activity ?? { docUpdatedAt: {}, links: [] };
  const typeById = new Map(objectTypes.map((t) => [t.id, t]));
  const byId = new Map(objects.map((o) => [o.id, o]));
  const editedAt = (o: AnnotoObject) => {
    const doc = activity.docUpdatedAt[o.id];
    return doc && doc > o.updatedAt ? doc : o.updatedAt;
  };
  const projectType = findProjectType(objectTypes);
  const wpDef = projectType ? workPersonalDef(projectType) : null;
  const slugDef = projectType?.properties.find((d) => d.name === CLICKUP_PROJECT_PROP);

  const clickups = feed.filter((i) => i.status === 'open' && i.data.kind === 'project');
  const asks = feed
    .filter((i) => i.status === 'open' && i.data.kind === 'ask' && !isSnoozed(i, now))
    .map((item) => ({ item, ref: askProject(item, feed) }))
    .filter((a): a is { item: FeedItem; ref: ProjectRef } => a.ref !== null);
  const waitingOn = (name: string, ...slugs: (string | null | undefined)[]) =>
    asks.filter(({ ref }) => norm(ref.name) === norm(name) || (ref.id !== null && slugs.includes(ref.id))).map((a) => a.item);
  const used = new Set<string>();
  const rows: ProjectRow[] = [];
  const projects = projectType ? objects.filter((o) => o.typeId === projectType.id) : [];
  // ponytail: one pass over links, tasks and objects builds these, so the loop below costs per
  // project, not per project × workspace (5k notes took ~90ms a render, 20k over a second).
  const { linksFrom, linksTo, openTasks, meetingsOf } = indexWorkspace(input, projectType, typeById);

  for (const p of projects) {
    const slug = slugDef ? p.properties?.[slugDef.id] : undefined;
    const clickup = clickups.find((c) => !used.has(c.id) && (c.externalId === slug || norm(c.title) === norm(p.title))) ?? null;
    if (clickup) used.add(clickup.id);
    const counts = clickup?.data.kind === 'project' ? clickup.data : { openCount: 0, overdueCount: 0 };

    // Todos in its document, and task objects it embeds (a promoted todo becomes its own object).
    const embedded = [...new Set(linksFrom.get(p.id))].filter((id) => id !== p.id);
    const open = [
      ...(openTasks.get(p.id) ?? []),
      ...embedded.flatMap((id) => (openTasks.get(id) ?? []).filter((t) => t.task.kind === 'object')),
    ].sort((a, b) => a.at - b.at).map((t) => t.task);
    const overdue = open.filter((t) => t.date !== null && t.date < today).length + counts.overdueCount;
    const openCount = open.length + counts.openCount;

    // The most recently edited object linking here (the first, on a tie).
    let linker: AnnotoObject | undefined;
    for (const id of linksTo.get(p.id) ?? []) {
      const o = byId.get(id);
      if (o && (!linker || editedAt(o).localeCompare(editedAt(linker)) > 0)) linker = o;
    }
    const meetings = meetingsOf.get(p.id) ?? [];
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
    const group = typeof label === 'string' && groups.includes(label) ? label : clickup ? trackerGroup(clickup) : UNSORTED;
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
      key: `clickup:${c.id}`, name: c.title, group: trackerGroup(c), objectId: null, clickup: c, signals,
      next: clickupNext(c), chip: chipFor(c.data.overdueCount, c.data.openCount), detail: null,
      overdue: c.data.overdueCount, lastActivity: c.lastActivityAt, waiting: waitingOn(c.title, c.externalId),
    });
  }

  return rows.sort((a, b) =>
    groups.indexOf(a.group) - groups.indexOf(b.group) || byPressing(a, b));
}
