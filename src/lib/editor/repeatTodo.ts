// Repeating to-dos in a doc. The rule rides on the to-do's date pill (`dueDate` node, `repeat` attr). Marking the
// to-do done inserts the next occurrence right after it and moves the rule there: the done one stays as history,
// and only one open to-do of a series ever carries the rule. Putting it back to open while that next one is still
// untouched takes it away again, so ticking twice never leaves two.
//
// The next one's id comes from the done one's, and its content from the done one and the day: two devices that
// tick the same to-do write the same insert, which the doc merge keeps once.
import type { ProseMirrorJSON } from '../../types/domain';
import { formatRule, nextOccurrence, parseRule, type RepeatRule } from '../tasks/repeat';
import type { TaskState } from '../tasks/types';
import { isTime } from '../tasks/time';
import { addDays } from '../date/day';

type PMNode = ProseMirrorJSON;
type Attrs = Record<string, unknown>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Date pill attributes. A repeating or timed pill also writes its rule and time into `label`, as RRULE parts
 * ('FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=30'): a version of Annoto before them drops the unknown `repeat` and
 * `time` attributes when its editor saves the note, but keeps `label`, so neither is lost.
 */
export function pillAttrs(date: string, label: string, rule: RepeatRule | null, time: string | null = null): Attrs {
  const repeat = rule ? formatRule(rule) : null;
  const copy = [repeat, isTime(time) ? timeParts(time) : null].filter(Boolean).join(';');
  return { date, label: copy || label, repeat, time: isTime(time) ? time : null };
}

const timeParts = (time: string): string => {
  const [h, m] = time.split(':').map(Number);
  return `BYHOUR=${h};BYMINUTE=${m}`;
};
const TIME_PART = /^BY(HOUR|MINUTE)=/;

/** The label's RRULE parts without the time ones, so the rule reads as before times. */
function labelRule(label: unknown): unknown {
  return typeof label === 'string' ? label.split(';').filter((p) => !TIME_PART.test(p)).join(';') : label;
}

/** The time a label copy holds ('BYHOUR=9;BYMINUTE=30' → '09:30'), or null. */
function labelTime(label: unknown): string | null {
  if (typeof label !== 'string') return null;
  const h = /(?:^|;)BYHOUR=(\d{1,2})(?:;|$)/.exec(label)?.[1];
  const m = /(?:^|;)BYMINUTE=(\d{1,2})(?:;|$)/.exec(label)?.[1];
  if (h === undefined || m === undefined) return null;
  const time = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
  return isTime(time) ? time : null;
}

/** The rule a date pill carries: its `repeat`, else the copy in `label` an older version kept. */
export function pillRule(attrs: Attrs | undefined): RepeatRule | null {
  return parseRule(attrs?.repeat) ?? parseRule(labelRule(attrs?.label));
}

/** The time a date pill carries ('HH:MM'): its `time`, else the copy in `label` an older version kept; or null. */
export function pillTime(attrs: Attrs | undefined): string | null {
  const time = attrs?.time;
  return isTime(time) ? time : labelTime(attrs?.label);
}

const pillDate = (attrs: Attrs | undefined): string => (typeof attrs?.date === 'string' ? attrs.date : '');

/** The pill's attributes with its rule taken off (the date and time stay). */
export function withoutRuleAttrs(attrs: Attrs | undefined): Attrs {
  return { ...attrs, ...pillAttrs(pillDate(attrs), pillDate(attrs), null, pillTime(attrs)) };
}

/** The pill's attributes repeating by `rule` (the time stays). */
export function withRuleAttrs(attrs: Attrs | undefined, rule: RepeatRule): Attrs {
  return { ...attrs, ...pillAttrs(pillDate(attrs), '', rule, pillTime(attrs)) };
}

/** The pill's attributes with `time` ('HH:MM') set, or taken off when null (the date and rule stay). */
export function withTimeAttrs(attrs: Attrs | undefined, time: string | null): Attrs {
  return { ...attrs, ...pillAttrs(pillDate(attrs), pillDate(attrs), pillRule(attrs), time) };
}

/** The to-do's own date pill: the first in it, not counting nested to-dos (their dates are theirs). */
export function todoPill(item: PMNode): PMNode | null {
  for (const child of item.content ?? []) {
    const found = pillIn(child);
    if (found) return found;
  }
  return null;
}

function pillIn(node: PMNode): PMNode | null {
  // A malformed pill (no date) is skipped, as if it were not there.
  if (node.type === 'dueDate') return typeof node.attrs?.date === 'string' && node.attrs.date ? node : null;
  if (node.type === 'taskItem') return null;
  for (const child of node.content ?? []) {
    const found = pillIn(child);
    if (found) return found;
  }
  return null;
}

/** `item` with its own pill (see todoPill) passed through `edit`; an edit that gives null takes the pill out. */
function mapPill(item: PMNode, edit: (pill: PMNode) => PMNode | null): PMNode {
  const target = todoPill(item);
  if (!target) return item;
  const map = (node: PMNode): PMNode => {
    if (!node.content || (node.type === 'taskItem' && node !== item)) return node;
    const content = node.content.flatMap((c) => (c === target ? edit(c) ?? [] : [map(c)]));
    return content.length !== node.content.length || content.some((c, i) => c !== node.content![i]) ? { ...node, content } : node;
  };
  return map(item);
}

/**
 * The to-do `item` due on `date`; null takes its pill off (all of them: a second one would become its day). A pill keeps its place and its rule, and its time when
 * `time` is undefined; a to-do without one gets it at the end of its first line. `label` is the date in words, for a
 * pill with no time or rule.
 */
export function withDue(item: PMNode, date: string | null, time: string | null | undefined, label: string): PMNode {
  if (!date) return todoPill(item) ? withDue(mapPill(item, () => null), null, time, label) : item;
  const old = todoPill(item)?.attrs;
  const attrs = { ...old, ...pillAttrs(date, label, pillRule(old), time === undefined ? pillTime(old) : time) };
  if (old) return mapPill(item, (pill) => ({ ...pill, attrs }));
  const [line = { type: 'paragraph' }, ...rest] = item.content ?? [];
  const words = line.content ?? [];
  // The space a pill taken off left behind serves the next one.
  const space = words[words.length - 1]?.text?.endsWith(' ') ? [] : [{ type: 'text', text: ' ' }];
  return { ...item, content: [{ ...line, content: [...words, ...space, { type: 'dueDate', attrs }] }, ...rest] };
}

// ponytail: FNV-1a, four seeds → 128 bits shaped like a UUID. Ids only need to be unique within a workspace.
function fnv1a(text: string, seed: number): string {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The id of the occurrence after to-do `id`: the same on every device. */
export function successorTaskId(id: string): string {
  const hex = [1, 2, 3, 4].map((seed) => fnv1a(`${id}>next`, seed)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** The open to-do that follows `item` when it is done on `today`; null when it does not repeat. */
export function todoSuccessor(item: PMNode, today: string): PMNode | null {
  const pill = todoPill(item);
  const rule = pillRule(pill?.attrs);
  const due = pill?.attrs?.date;
  const id = item.attrs?.id;
  if (!rule || typeof due !== 'string' || !DAY.test(due) || typeof id !== 'string' || !id) return null;
  const nextPill: PMNode = { type: 'dueDate', attrs: pillAttrs(nextOccurrence(rule, due, today), '', rule, pillTime(pill?.attrs)) };
  // Its first line only: notes and nested to-dos under it stay with the done one. A pill outside that line
  // moves to its end.
  const line = item.content?.[0] ?? { type: 'paragraph' };
  const mapped = mapPill(item, () => nextPill).content?.[0];
  const firstLine = mapped && mapped !== line
    ? mapped
    : { ...line, content: [...(line.content ?? []), { type: 'text', text: ' ' }, nextPill] };
  return {
    type: 'taskItem',
    attrs: { ...item.attrs, id: successorTaskId(id), state: 'open', checked: false },
    content: [firstLine],
  };
}

function plainText(node: PMNode | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'wikilink') return String(node.attrs?.label ?? '');
  return (node.content ?? []).map(plainText).join('');
}

/** True when `due` is what `rule` gave after `from`, on `today` or a day before it (it was done some days ago). */
function isRuleDate(rule: RepeatRule, from: string, due: string, today: string): boolean {
  return due <= nextOccurrence(rule, from, today) && due === nextOccurrence(rule, from, addDays(due, -1));
}

/** True when `next` is still the occurrence `item` made: open, one line, same words, day and time. Only then may it go. */
export function isUntouchedSuccessor(item: PMNode, next: PMNode | undefined, today: string): boolean {
  const [from, to] = [todoPill(item)?.attrs, next && todoPill(next)?.attrs];
  const rule = pillRule(to);
  return (
    !!rule && DAY.test(pillDate(from)) && DAY.test(pillDate(to)) &&
    isRuleDate(rule, pillDate(from), pillDate(to), today) && pillTime(from) === pillTime(to) &&
    next?.type === 'taskItem' &&
    typeof item.attrs?.id === 'string' &&
    next.attrs?.id === successorTaskId(item.attrs.id) &&
    next.attrs?.state === 'open' &&
    (next.content ?? []).length === 1 &&
    plainText(next.content?.[0]) === plainText(item.content?.[0])
  );
}

/** The to-do that is done, its rule moved on. */
export function withoutRule(item: PMNode): PMNode {
  return mapPill(item, (pill) => ({ ...pill, attrs: withoutRuleAttrs(pill.attrs) }));
}

function withRule(item: PMNode, rule: RepeatRule): PMNode {
  return mapPill(item, (pill) => ({ ...pill, attrs: withRuleAttrs(pill.attrs, rule) }));
}

function hasTaskId(node: PMNode, id: string): boolean {
  return (node.type === 'taskItem' && node.attrs?.id === id) || (node.content ?? []).some((c) => hasTaskId(c, id));
}

/**
 * `doc` after to-do `taskId` went from `prev` to `next` (its state already written): done adds the next
 * occurrence, back from done takes an untouched one away and gives its rule back.
 */
export function applyRepeat(doc: PMNode, taskId: string, prev: TaskState, next: TaskState, today: string): PMNode {
  const toDone = next === 'done' && prev !== 'done';
  const fromDone = prev === 'done' && next !== 'done';
  if (!toDone && !fromDone) return doc;
  const visit = (node: PMNode): PMNode | null => {
    const items = node.content ?? [];
    const i = items.findIndex((c) => c.type === 'taskItem' && c.attrs?.id === taskId);
    if (i === -1) {
      for (let k = 0; k < items.length; k++) {
        const changed = visit(items[k]);
        if (changed) return { ...node, content: [...items.slice(0, k), changed, ...items.slice(k + 1)] };
      }
      return null;
    }
    const item = items[i];
    if (toDone) {
      const successor = todoSuccessor(item, today);
      if (!successor || hasTaskId(doc, String(successor.attrs?.id))) return null;
      return { ...node, content: [...items.slice(0, i), withoutRule(item), successor, ...items.slice(i + 1)] };
    }
    const after = items[i + 1];
    const rule = after ? pillRule(todoPill(after)?.attrs) : null;
    if (!rule || !todoPill(item) || !isUntouchedSuccessor(item, after, today)) return null;
    return { ...node, content: [...items.slice(0, i), withRule(item, rule), ...items.slice(i + 2)] };
  };
  return visit(doc) ?? doc;
}
