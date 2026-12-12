// The Plan's To plan list in groups: by when it is due, the project, the objects it links to, a tag, the type of its
// note, or a person. Each group has a colour its blocks wear on the grid, and the time planned for it in view.
import type { AnnotoObject, ObjectType, Tag } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { asTypeColor, TYPE_COLORS, type TypeColor } from '../typeColor';
import { objectLabel } from '../objectLabel';
import { addDays } from '../date/day';
import { weekStart } from '../review/week';
import { extractRelations } from '../types/objectRelations';
import type { Block } from './grid';

export type GroupBy = 'due' | 'project' | 'link' | 'tag' | 'type' | 'person' | 'none';

/** The choices, in the order the menu shows them. */
export const GROUP_BYS: { id: GroupBy; label: string }[] = [
  { id: 'due', label: 'Due date' },
  { id: 'project', label: 'Project' },
  { id: 'link', label: 'Link' },
  { id: 'tag', label: 'Tag' },
  { id: 'type', label: 'Type' },
  { id: 'person', label: 'Person' },
  { id: 'none', label: 'None' },
];

/** One group a to-do is in; `color` undefined until colorMap gives it one. */
export interface GroupRef { key: string; name: string; color: TypeColor | undefined }

export interface Group extends GroupRef {
  /** Its to-dos still to plan, in the list's order. */
  tasks: TaskItem[];
  /** Minutes of its to-dos planned on the days in view. */
  planned: number;
}

/** What grouping reads from the workspace. */
export interface GroupContext {
  today: string;
  objectsById: Map<string, AnnotoObject>;
  typesById: Map<string, ObjectType>;
  /** Object id → its tag names. */
  tagsOf: Map<string, string[]>;
  tags: Tag[];
  projectTypeId: string | null;
  personTypeId: string | null;
}

const DUE: Record<'late' | 'today' | 'week' | 'later' | 'none', GroupRef> = {
  late: { key: 'due:late', name: 'Overdue', color: 'red' },
  today: { key: 'due:today', name: 'Today', color: 'blue' },
  week: { key: 'due:week', name: 'This week', color: 'teal' },
  later: { key: 'due:later', name: 'Later', color: 'violet' },
  none: { key: 'due:none', name: 'No date', color: 'slate' },
};
const DUE_ORDER = Object.values(DUE).map((g) => g.key);

const NONE: Record<Exclude<GroupBy, 'due' | 'none'>, string> = {
  project: 'No project', link: 'No link', tag: 'No tag', type: 'No type', person: 'No one',
};

// Colours for groups with none of their own: slate is the "No …" groups', indigo the app's (what you can act on).
const PALETTE = TYPE_COLORS.filter((c) => c !== 'slate' && c !== 'indigo');

/**
 * Each group's colour: its own (a tag's, a type's, a due group's), else one no other group has yet, handed out in
 * the order of the groups' keys so the same groups keep the same colours; past the palette they repeat.
 */
export function colorMap(refs: GroupRef[]): Map<string, TypeColor> {
  const out = new Map<string, TypeColor>();
  const used = new Set<TypeColor>();
  const unique = [...new Map(refs.map((r) => [r.key, r])).values()];
  for (const r of unique) {
    if (!r.color) continue;
    out.set(r.key, r.color);
    used.add(r.color);
  }
  const rest = unique.filter((r) => !r.color).sort((a, b) => a.key.localeCompare(b.key));
  rest.forEach((r, i) => {
    const color = PALETTE.find((c) => !used.has(c)) ?? PALETTE[i % PALETTE.length];
    out.set(r.key, color);
    used.add(color);
  });
  return out;
}

function dueGroup(task: TaskItem, today: string): GroupRef {
  if (!task.date) return DUE.none;
  if (task.date < today) return DUE.late;
  if (task.date === today) return DUE.today;
  return task.date <= addDays(weekStart(today), 6) ? DUE.week : DUE.later;
}

const objectRef = (o: AnnotoObject, prefix: string): GroupRef => ({ key: `${prefix}:${o.id}`, name: objectLabel(o.title), color: undefined });

/** The objects of type `typeId` a to-do belongs to: those it links to, else its note when it is one, else what its
 *  note points to in its properties. */
function ofType(task: TaskItem, typeId: string | null, ctx: GroupContext): AnnotoObject[] {
  if (!typeId) return [];
  const linked = (task.links ?? []).map((id) => ctx.objectsById.get(id)).filter((o): o is AnnotoObject => o?.typeId === typeId);
  if (linked.length) return linked;
  const note = ctx.objectsById.get(task.objectId);
  if (!note) return [];
  if (note.typeId === typeId) return [note];
  const defs = ctx.typesById.get(note.typeId)?.properties ?? [];
  return extractRelations(defs, note.properties)
    .map((e) => ctx.objectsById.get(e.targetId))
    .filter((o): o is AnnotoObject => o?.typeId === typeId);
}

/** The groups `task` is in under `by` (at least one: the "No …" group when nothing fits). */
export function groupsOf(task: TaskItem, by: GroupBy, ctx: GroupContext): GroupRef[] {
  const note = ctx.objectsById.get(task.objectId);
  const fallback = (kind: keyof typeof NONE): GroupRef[] => [{ key: `${kind}:none`, name: NONE[kind], color: 'slate' }];
  switch (by) {
    case 'due': return [dueGroup(task, ctx.today)];
    case 'none': return [{ key: 'all', name: 'All to-dos', color: asTypeColor(ctx.typesById.get(task.sourceTypeId)?.color) }];
    case 'type': {
      const type = ctx.typesById.get(task.sourceTypeId);
      return type ? [{ key: `type:${type.id}`, name: type.name, color: asTypeColor(type.color) }] : fallback('type');
    }
    case 'tag': {
      const names = ctx.tagsOf.get(task.objectId) ?? [];
      if (!names.length) return fallback('tag');
      return [...names].sort().map((name) => {
        return { key: `tag:${name}`, name: `#${name}`, color: asTypeColor(ctx.tags.find((t) => t.name === name)?.color) };
      });
    }
    case 'link': {
      const linked = (task.links ?? []).map((id) => ctx.objectsById.get(id)).filter((o): o is AnnotoObject => !!o);
      if (linked.length) return linked.map((o) => objectRef(o, 'link'));
      return note ? [objectRef(note, 'link')] : fallback('link');
    }
    case 'project':
    case 'person': {
      const found = ofType(task, by === 'project' ? ctx.projectTypeId : ctx.personTypeId, ctx);
      return found.length ? found.map((o) => objectRef(o, by)) : fallback(by);
    }
  }
}

/** The colour a block wears: its first group's; with no groups, its note's type's. */
export function groupColor(task: TaskItem, by: GroupBy, ctx: GroupContext, colors: Map<string, TypeColor>): TypeColor | undefined {
  const ref = groupsOf(task, by, ctx)[0];
  return by === 'none' ? ref?.color : colors.get(ref?.key ?? '');
}

/**
 * `toPlan` in groups, each with the minutes its to-dos have on the grid (`planned`, the blocks in view). A group with
 * only planned to-dos still shows, so its time is seen. Due groups keep their order; the others go by name, the
 * "No …" group last. A to-do in two groups (two tags, two links) is in both.
 */
export function groupTasks(toPlan: TaskItem[], planned: Block[], by: GroupBy, ctx: GroupContext, colors: Map<string, TypeColor>): Group[] {
  const groups = new Map<string, Group>();
  const add = (task: TaskItem, minutes: number) => {
    for (const ref of groupsOf(task, by, ctx)) {
      const group = groups.get(ref.key) ?? { ...ref, color: colors.get(ref.key) ?? ref.color, tasks: [], planned: 0 };
      groups.set(ref.key, minutes ? { ...group, planned: group.planned + minutes } : { ...group, tasks: [...group.tasks, task] });
    }
  };
  toPlan.forEach((t) => add(t, 0));
  planned.forEach((b) => add(b.task, b.duration));
  const list = [...groups.values()];
  if (by === 'due') return list.sort((a, b) => DUE_ORDER.indexOf(a.key) - DUE_ORDER.indexOf(b.key));
  const last = (g: Group) => (g.key.endsWith(':none') ? 1 : 0);
  return list.sort((a, b) => last(a) - last(b) || a.name.localeCompare(b.name));
}

/** True when `task` or one of its groups has every word of `query` (any case): what the list's filter keeps. */
export function matches(task: TaskItem, groups: GroupRef[], query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [task.text, objectLabel(task.sourceTitle), ...groups.map((g) => g.name)].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Which to-dos the list shows by when they are due: all, those due by the last day in view (late ones too), late
 *  ones, or those with no date. */
export type DueFilter = 'all' | 'by' | 'late' | 'undated';

export const DUE_FILTERS: { id: DueFilter; label: string }[] = [
  { id: 'all', label: 'Any date' },
  { id: 'by', label: 'Due by then' },
  { id: 'late', label: 'Overdue' },
  { id: 'undated', label: 'No date' },
];

export function dueFilter(task: TaskItem, filter: DueFilter, today: string, lastDay: string): boolean {
  switch (filter) {
    case 'all': return true;
    case 'by': return !!task.date && task.date <= lastDay;
    case 'late': return !!task.date && task.date < today;
    case 'undated': return !task.date;
  }
}
