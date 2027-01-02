import type { ProseMirrorJSON } from '../../types/domain';
import { newId } from '../db/ids';
import { BLOCK_COLORS, BLOCK_ICONS, TRACKER_MAX_GOAL } from '../editor/blocks/blockModel';
import { CALLOUT_KINDS, calloutKind, type CalloutKind } from '../editor/Callout';
import { HEADING_ICONS } from '../editor/HeadingIcon';
import { wikilinkNodeJSON } from '../editor/wikilink';
import { formatDueLabel } from '../tasks/format';
import { TASK_STATES, type TaskState } from '../tasks/types';

/**
 * MCP `blocks`: a small, explicit JSON shape an agent can write, turned into the same
 * ProseMirror nodes the editor makes (headings with icons, todos with due pills,
 * checklists, decisions, tables, toggles, wikilinks). Inline text understands **bold**, *italic*,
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
const MAX_COLUMNS = 20;
/** Toggles and callouts inside one another, at most this deep. */
const MAX_DEPTH = 3;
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

/** A cell's text: a string, or a number written as one (an amount, a count). */
function cellText(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') throw new BlockInputError('table cells must be text');
  if (v.length > MAX_TEXT) throw new BlockInputError(`a table cell must be at most ${MAX_TEXT} characters`);
  return v.trim();
}

/** `{ rows: [[cell text]], header? }`: the first row is the header unless header is false; short rows get empty cells. */
function table(r: Raw, ctx: BlockCtx): ProseMirrorJSON {
  if (r.header !== undefined && typeof r.header !== 'boolean') throw new BlockInputError('table header must be true or false');
  const rows = list(r.rows, 'table rows').map((row) => {
    if (!Array.isArray(row) || row.length === 0) throw new BlockInputError('each table row must be a non-empty array of cell texts');
    if (row.length > MAX_COLUMNS) throw new BlockInputError(`a table row has at most ${MAX_COLUMNS} cells`);
    return row.map(cellText);
  });
  const width = Math.max(...rows.map((row) => row.length));
  const cell = (type: string, text: string): ProseMirrorJSON => {
    const content = inline(text, ctx);
    return { type, content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
  };
  return {
    type: 'table',
    content: rows.map((row, i) => ({
      type: 'tableRow',
      content: Array.from({ length: width }, (_, c) => cell(r.header !== false && i === 0 ? 'tableHeader' : 'tableCell', row[c] ?? '')),
    })),
  };
}

export interface TableBlock { type: 'table'; header: boolean; rows: string[][] }

/** A text node in the inline format `inline()` reads back: **bold**, *italic*, [label](url). */
function markedText(n: ProseMirrorJSON): string {
  const marks = n.marks ?? [];
  const has = (type: string) => marks.some((m) => m.type === type);
  let t = n.text ?? '';
  if (has('italic')) t = `*${t}*`;
  if (has('bold')) t = `**${t}**`;
  const href = marks.find((m) => m.type === 'link')?.attrs?.href;
  return typeof href === 'string' ? `[${t}](${href})` : t;
}

/** A node's words in the inline format; a list's items (a cell's blocks) join with a space.
 *  ponytail: a list or code block in a cell flattens to one line; the table block has nothing richer. */
function inlineText(n: ProseMirrorJSON): string {
  switch (n.type) {
    case 'text': return markedText(n);
    case 'wikilink': return `[[${String(n.attrs?.label ?? '')}]]`;
    case 'hardBreak': return ' ';
    case 'dueDate': return String(n.attrs?.date ?? '');
    case 'paragraph': case 'heading': case 'codeBlock': return (n.content ?? []).map(inlineText).join('');
    default: return (n.content ?? []).map(inlineText).filter(Boolean).join(' ');
  }
}

/** One table as a table block: merged cells spread into empty ones, header when the whole first row is header cells. */
function tableBlock(node: ProseMirrorJSON): TableBlock {
  const grid: string[][] = [];
  (node.content ?? []).forEach((row, r) => {
    grid[r] ??= [];
    let c = 0;
    for (const cell of row.content ?? []) {
      while (grid[r][c] !== undefined) c++; // taken by a cell above that spans down
      const across = Math.max(1, Number(cell.attrs?.colspan) || 1);
      const down = Math.max(1, Number(cell.attrs?.rowspan) || 1);
      for (let i = 0; i < down; i++) for (let j = 0; j < across; j++) (grid[r + i] ??= [])[c + j] = i || j ? '' : inlineText(cell).trim();
      c += across;
    }
  });
  const width = Math.max(0, ...grid.map((row) => row.length));
  const firstRow = node.content?.[0]?.content ?? [];
  return {
    type: 'table',
    header: firstRow.length > 0 && firstRow.every((c) => c.type === 'tableHeader'),
    rows: grid.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? '')),
  };
}

/** The tables in a note's body as MCP table blocks, the shape create_object and update_object take. */
export function tableBlocks(doc: ProseMirrorJSON | null | undefined): TableBlock[] {
  if (!doc) return [];
  if (doc.type === 'table') return [tableBlock(doc)];
  return (doc.content ?? []).flatMap(tableBlocks);
}

export interface ToggleBlock { type: 'toggle'; text: string; blocks: Raw[] }

/** A to-do as a tasks item: its words without the date pill, the pill's day as `due`. */
function taskBlock(item: ProseMirrorJSON): Raw {
  const line = item.content?.[0]?.content ?? [];
  const due = line.find((n) => n.type === 'dueDate')?.attrs?.date;
  const state = item.attrs?.state ?? (item.attrs?.checked ? 'done' : 'open');
  return { text: line.filter((n) => n.type !== 'dueDate').map(inlineText).join('').trim(), state, ...(typeof due === 'string' ? { due } : {}) };
}

/** A block in the shape toNodes reads; a kind it has no block for is a paragraph of its words, an empty one nothing.
 *  ponytail: cards (checklist, decision, tracker, link, embed) read back as their words; add their shapes when an AI
 *  needs to rewrite them inside a toggle. */
function blockOf(n: ProseMirrorJSON): Raw | null {
  const words = inlineText(n).trim();
  // An empty item would not write back (toNodes needs words), so it stays out; a list of only empty ones is nothing.
  const listOf = (type: string, items: unknown[]) => (items.length ? { type, items } : null);
  const lines = () => (n.content ?? []).map((i) => inlineText(i).trim()).filter(Boolean);
  switch (n.type) {
    case 'heading': return words ? { type: 'heading', level: n.attrs?.level ?? 2, text: words } : null;
    case 'blockquote': return !words ? null : calloutKind(n.attrs) ? { ...calloutBlock(n) } : { type: 'quote', text: words };
    case 'bulletList': return listOf('bullets', lines());
    case 'orderedList': return listOf('numbered', lines());
    case 'taskList': return listOf('tasks', (n.content ?? []).map(taskBlock).filter((t) => t.text));
    case 'table': return { ...tableBlock(n) };
    case 'horizontalRule': return { type: 'divider' };
    case 'toggle': return { ...toggleBlock(n) };
    default: return words ? { type: 'paragraph', text: words } : null;
  }
}

function toggleBlock(node: ProseMirrorJSON): ToggleBlock {
  const [first, ...rest] = node.content ?? [];
  return { type: 'toggle', text: first ? inlineText(first).trim() : '', blocks: rest.map(blockOf).filter((b): b is Raw => b !== null) };
}

/** The toggles in a note's body as MCP toggle blocks (one inside another stays in its blocks). */
export function toggleBlocks(doc: ProseMirrorJSON | null | undefined): ToggleBlock[] {
  if (!doc) return [];
  if (doc.type === 'toggle') return [toggleBlock(doc)];
  return (doc.content ?? []).flatMap(toggleBlocks);
}

export interface CalloutBlock { type: 'callout'; kind: CalloutKind; text?: string; blocks?: Raw[] }

/** A callout whose first line is a paragraph has it as its text; the rest, or all of a list, is in its blocks. */
function calloutBlock(node: ProseMirrorJSON): CalloutBlock {
  const [first, ...rest] = node.content ?? [];
  const text = first?.type === 'paragraph' ? inlineText(first).trim() : '';
  const blocks = (text ? rest : node.content ?? []).map(blockOf).filter((b): b is Raw => b !== null);
  return { type: 'callout', kind: calloutKind(node.attrs) ?? 'note', ...(text ? { text } : {}), ...(blocks.length ? { blocks } : {}) };
}

/** The callouts in a note's body as MCP callout blocks. */
export function calloutBlocks(doc: ProseMirrorJSON | null | undefined): CalloutBlock[] {
  if (!doc) return [];
  if (doc.type === 'blockquote' && calloutKind(doc.attrs)) return inlineText(doc).trim() ? [calloutBlock(doc)] : [];
  return (doc.content ?? []).flatMap(calloutBlocks);
}

/** Converts MCP blocks to editor nodes. Returns the nodes and the ids of the todos it created. */
export function toNodes(blocks: unknown, ctx: BlockCtx): { nodes: ProseMirrorJSON[]; taskIds: string[] } {
  const taskIds: string[] = [];
  return { nodes: nodesOf(blocks, ctx, taskIds, 0), taskIds };
}

function nodesOf(blocks: unknown, ctx: BlockCtx, taskIds: string[], depth: number): ProseMirrorJSON[] {
  const inside = (r: Raw): ProseMirrorJSON[] => {
    if (depth >= MAX_DEPTH) throw new BlockInputError(`${String(r.type)}s nest at most ${MAX_DEPTH} deep`);
    return r.blocks === undefined || (Array.isArray(r.blocks) && r.blocks.length === 0) ? [] : nodesOf(r.blocks, ctx, taskIds, depth + 1);
  };
  return list(blocks, 'blocks').map((b): ProseMirrorJSON => {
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
      case 'table':
        return table(r, ctx);
      case 'toggle': {
        return { type: 'toggle', content: [para(str(r.text, 'toggle text'), ctx), ...inside(r)] };
      }
      case 'callout': {
        const lines = inside(r);
        const first = r.text === undefined && lines.length ? [] : [para(str(r.text, 'callout text'), ctx)];
        return { type: 'blockquote', attrs: { callout: oneOf(r.kind, CALLOUT_KINDS, 'callout kind') ?? 'note' }, content: [...first, ...lines] };
      }
      case 'divider':
        return { type: 'horizontalRule' };
      default:
        throw new BlockInputError(`unknown block type ${JSON.stringify(r.type)}: use heading, paragraph, quote, bullets, numbered, tasks, checklist, decision, tracker, link, embed, table, toggle, callout, divider`);
    }
  });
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
    'embed {title} (card of an existing note) · ' +
    `table {rows: [[cell text]], header: true} (first row is the header; at most ${MAX_COLUMNS} columns; get_object returns tables in this shape) · ` +
    'toggle {text, blocks: [blocks]} (text is its first line, always shown; blocks show when the reader opens it; get_object returns toggles in this shape) · ' +
    `callout {kind: ${CALLOUT_KINDS.join('|')}, text, blocks: [blocks]} (a box for what the reader must not miss; blocks are optional; get_object returns callouts in this shape) · divider. ` +
    `Inline text: **bold**, *italic*, [label](https://…), [[Note title]] links an existing note. Block icons: ${BLOCK_ICONS.join(', ')}; colors: ${BLOCK_COLORS.join(', ')}.`,
  items: { type: 'object' },
};
