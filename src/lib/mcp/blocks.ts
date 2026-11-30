import type { ProseMirrorJSON } from '../../types/domain';
import { newId } from '../db/ids';
import { BLOCK_COLORS, BLOCK_ICONS, TRACKER_MAX_GOAL } from '../editor/blocks/blockModel';
import { HEADING_ICONS } from '../editor/HeadingIcon';
import { wikilinkNodeJSON } from '../editor/wikilink';
import { formatDueLabel } from '../tasks/format';
import { TASK_STATES, type TaskState } from '../tasks/types';

/**
 * MCP `blocks`: a small, explicit JSON shape an agent can write, turned into the same
 * ProseMirror nodes the editor makes (headings with icons, todos with due pills,
 * checklists, decisions, wikilinks). Inline text understands **bold**, *italic*,
 * [label](https://…) and [[Note title]] (a link when a note has that title).
 */

/** A block the caller got wrong. tools.ts reports it as an `isError` tool result. */
export class BlockInputError extends Error {}

type Raw = Record<string, unknown>;
export interface BlockCtx {
  today: string;
  /** Resolves `[[Title]]` to a note; null leaves the text as typed. */
  findNote: (title: string) => { id: string; title: string } | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 2000;
const MAX_ITEMS = 100;
const INLINE_RE = /\*\*(.+?)\*\*|\*(.+?)\*|\[\[(.+?)\]\]|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

function str(v: unknown, what: string, required = true): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s && required) throw new BlockInputError(`${what} is required`);
  if (s.length > MAX_TEXT) throw new BlockInputError(`${what} must be at most ${MAX_TEXT} characters`);
  return s;
}

function list(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v) || v.length === 0) throw new BlockInputError(`${what} must be a non-empty array`);
  if (v.length > MAX_ITEMS) throw new BlockInputError(`${what} must have at most ${MAX_ITEMS} items`);
  return v;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], what: string): T | null {
  if (v === undefined || v === null || v === '') return null;
  if (!allowed.includes(v as T)) throw new BlockInputError(`${what} must be one of ${allowed.join(', ')}`);
  return v as T;
}

export function inline(value: string, ctx: BlockCtx): ProseMirrorJSON[] {
  const out: ProseMirrorJSON[] = [];
  const plain = (t: string) => t && out.push({ type: 'text', text: t });
  let last = 0;
  for (const m of value.matchAll(INLINE_RE)) {
    plain(value.slice(last, m.index));
    const [, bold, italic, wiki, label, href] = m;
    if (bold) out.push({ type: 'text', text: bold, marks: [{ type: 'bold' }] });
    else if (italic) out.push({ type: 'text', text: italic, marks: [{ type: 'italic' }] });
    else if (wiki) {
      const note = ctx.findNote(wiki);
      if (note) out.push(wikilinkNodeJSON(note.id, note.title));
      else plain(`[[${wiki}]]`);
    } else out.push({ type: 'text', text: label, marks: [{ type: 'link', attrs: { href } }] });
    last = m.index! + m[0].length;
  }
  plain(value.slice(last));
  return out;
}

const para = (value: string, ctx: BlockCtx): ProseMirrorJSON => ({ type: 'paragraph', content: inline(value, ctx) });

/** One todo: `{ text, due?, state? }` or a plain string. `ids` collects the new task ids. */
function taskItem(raw: unknown, ctx: BlockCtx, ids: string[]): ProseMirrorJSON {
  const r: Raw = typeof raw === 'string' ? { text: raw } : (raw as Raw) ?? {};
  const due = r.due ?? null;
  if (due !== null && (typeof due !== 'string' || !DAY_RE.test(due))) throw new BlockInputError('task due must be YYYY-MM-DD');
  const state: TaskState = oneOf(r.state, TASK_STATES, 'task state') ?? 'open';
  const content = inline(str(r.text, 'task text'), ctx);
  if (due) content.push({ type: 'text', text: ' ' }, { type: 'dueDate', attrs: { date: due, label: formatDueLabel(due as string, ctx.today) } });
  const id = newId();
  ids.push(id);
  return { type: 'taskItem', attrs: { id, state, checked: state === 'done' }, content: [{ type: 'paragraph', content }] };
}

const taskList = (items: unknown, ctx: BlockCtx, ids: string[]): ProseMirrorJSON =>
  ({ type: 'taskList', content: list(items, 'items').map((i) => taskItem(i, ctx, ids)) });

function decision(r: Raw): ProseMirrorJSON {
  const options = list(r.options, 'decision options').map((o, i) => {
    const opt = (o ?? {}) as Raw;
    const lines = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);
    return { id: String.fromCharCode(97 + i), title: str(opt.title, 'option title'), pros: lines(opt.pros), cons: lines(opt.cons) };
  });
  const chosen = r.chosen === undefined || r.chosen === null || r.chosen === '' ? null
    : options.find((o) => o.title === r.chosen)?.id ?? null;
  if (r.chosen && !chosen) throw new BlockInputError('decision chosen must be the title of one of its options');
  return {
    type: 'decision',
    attrs: {
      name: str(r.name, 'decision name'),
      icon: oneOf(r.icon, BLOCK_ICONS, 'icon') ?? 'scale',
      color: oneOf(r.color, BLOCK_COLORS, 'color') ?? 'violet',
      options,
      chosen,
      why: str(r.why, 'decision why', false),
    },
  };
}

function tracker(r: Raw): ProseMirrorJSON {
  // The tracker is a row of pips (a step counter), not a progress bar for amounts.
  const num = (v: unknown, what: string) => {
    if (!Number.isInteger(v) || (v as number) < 0) throw new BlockInputError(`${what} must be a whole number ≥ 0`);
    return v as number;
  };
  const goal = num(r.goal, 'tracker goal');
  if (goal < 1 || goal > TRACKER_MAX_GOAL) throw new BlockInputError(`tracker goal must be between 1 and ${TRACKER_MAX_GOAL}: it counts steps, not amounts`);
  return {
    type: 'tracker',
    attrs: { name: str(r.name, 'tracker name'), icon: oneOf(r.icon, BLOCK_ICONS, 'icon') ?? 'target', color: oneOf(r.color, BLOCK_COLORS, 'color') ?? 'teal', value: num(r.value ?? 0, 'tracker value'), goal },
  };
}

function link(r: Raw): ProseMirrorJSON {
  const url = str(r.url, 'link url');
  if (!/^https:\/\/\S+$/.test(url)) throw new BlockInputError('link url must start with https://');
  return {
    type: 'linkPreview',
    attrs: { url, title: str(r.title, 'link title', false), desc: str(r.desc, 'link desc', false), icon: oneOf(r.icon, BLOCK_ICONS, 'icon') ?? 'globe', color: oneOf(r.color, BLOCK_COLORS, 'color') ?? 'blue' },
  };
}

/** Converts MCP blocks to editor nodes. Returns the nodes and the ids of the todos it created. */
export function toNodes(blocks: unknown, ctx: BlockCtx): { nodes: ProseMirrorJSON[]; taskIds: string[] } {
  const taskIds: string[] = [];
  const nodes = list(blocks, 'blocks').map((b): ProseMirrorJSON => {
    const r = (b ?? {}) as Raw;
    switch (r.type) {
      case 'heading': {
        const level = r.level ?? 2;
        if (level !== 1 && level !== 2 && level !== 3) throw new BlockInputError('heading level must be 1, 2 or 3');
        return { type: 'heading', attrs: { level, icon: oneOf(r.icon, HEADING_ICONS, 'heading icon') }, content: inline(str(r.text, 'heading text'), ctx) };
      }
      case 'paragraph':
        return para(str(r.text, 'paragraph text'), ctx);
      case 'quote':
        return { type: 'blockquote', content: [para(str(r.text, 'quote text'), ctx)] };
      case 'bullets':
        return { type: 'bulletList', content: list(r.items, 'items').map((i) => ({ type: 'listItem', content: [para(str(i, 'bullet'), ctx)] })) };
      case 'tasks':
        return taskList(r.items, ctx, taskIds);
      case 'checklist':
        return {
          type: 'checklist',
          attrs: { name: str(r.name, 'checklist name'), icon: oneOf(r.icon, BLOCK_ICONS, 'icon') ?? 'list', color: oneOf(r.color, BLOCK_COLORS, 'color') ?? 'indigo' },
          content: [taskList(r.items, ctx, taskIds)],
        };
      case 'decision':
        return decision(r);
      case 'numbered':
        return { type: 'orderedList', content: list(r.items, 'items').map((i) => ({ type: 'listItem', content: [para(str(i, 'step'), ctx)] })) };
      case 'tracker':
        return tracker(r);
      case 'link':
        return link(r);
      case 'embed': {
        const note = ctx.findNote(str(r.title, 'embed title'));
        if (!note) throw new BlockInputError(`embed: no note titled ${JSON.stringify(r.title)}`);
        return { type: 'objectEmbed', attrs: { objectId: note.id } };
      }
      case 'divider':
        return { type: 'horizontalRule' };
      default:
        throw new BlockInputError(`unknown block type ${JSON.stringify(r.type)}: use heading, paragraph, quote, bullets, numbered, tasks, checklist, decision, tracker, link, embed, divider`);
    }
  });
  return { nodes, taskIds };
}

/** JSON Schema for the `blocks` argument, shared by create_object and update_object. */
export const BLOCKS_SCHEMA = {
  type: 'array',
  maxItems: MAX_ITEMS,
  description:
    'Rich body, in order. Each block has a "type": heading {text, level 1-3, icon: target|pen|moon|history} · paragraph {text} · quote {text} · ' +
    'bullets {items: [text]} · numbered {items: [text]} (ordered steps) · tasks {items: [{text, due YYYY-MM-DD, state open|doing|done}]} · checklist {name, icon, color, items like tasks} · ' +
    'decision {name, options: [{title, pros: [text], cons: [text]}], chosen: option title, why} · ' +
    `tracker {name, value, goal 1-${TRACKER_MAX_GOAL}, icon, color} (step counter, whole numbers; not for amounts) · link {url https, title, desc} (preview card) · ` +
    'embed {title} (card of an existing note) · divider. ' +
    `Inline text: **bold**, *italic*, [label](https://…), [[Note title]] links an existing note. Block icons: ${BLOCK_ICONS.join(', ')}; colors: ${BLOCK_COLORS.join(', ')}.`,
  items: { type: 'object' },
};
