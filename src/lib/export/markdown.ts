import type { ProseMirrorJSON } from '../../types/domain';
import { asTaskState, type TaskState } from '../tasks/types';
import { describeRule } from '../tasks/repeat';
import { pillDuration, pillRule, pillTime } from '../editor/repeatTodo';
import { minutesOf, timeAt } from '../tasks/time';

type Node = ProseMirrorJSON;
type Mark = NonNullable<Node['marks']>[number];

/** What the converter needs from outside the document: where links and files point. */
export interface MarkdownContext {
  /** The text between `[[` and `]]` for a link to `targetId` (`label`: what the note shows). */
  link(targetId: string | null, label: string): string;
  /** Relative path of a saved file in the export, or null when it is not there. */
  file(attachmentId: string): string | null;
  /** Name of an embedded collection, or null when it is gone. */
  collectionName(collectionId: string): string | null;
}

/** A note's body (TipTap / ProseMirror JSON) as CommonMark with the GFM and Obsidian extras. */
export function docToMarkdown(doc: Node, ctx: MarkdownContext): string {
  return blocks(doc.content ?? [], ctx);
}

const TASK_MARK: Record<TaskState, string> = { open: ' ', doing: '/', done: 'x' };
/** Outermost first, so `[**a**](x)` nests the same way every time. Code is applied to the text itself. */
const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'highlight', 'underline'] as const;
const DELIMS: Record<string, [string, string]> = {
  bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], highlight: ['==', '=='], underline: ['<u>', '</u>'],
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

function blocks(nodes: Node[], ctx: MarkdownContext): string {
  return nodes.map((n) => block(n, ctx)).filter((s): s is string => s !== null && s !== '').join('\n\n');
}

function block(node: Node, ctx: MarkdownContext): string | null {
  const a = node.attrs ?? {};
  switch (node.type) {
    case 'paragraph': return inline(node.content ?? [], ctx);
    case 'heading': {
      const text = inline(node.content ?? [], ctx, true);
      const level = Math.min(Math.max(Number(a.level) || 1, 1), 6);
      return text ? `${'#'.repeat(level)} ${text}` : null;
    }
    case 'bulletList': return items(node, () => '- ', ctx);
    case 'orderedList': {
      const start = Number(a.start) || 1;
      return items(node, (i) => `${start + i}. `, ctx);
    }
    case 'taskList': return items(node, (_, item) => `- [${TASK_MARK[asTaskState(item.attrs?.state, item.attrs?.checked)]}] `, ctx);
    case 'blockquote': return quote(blocks(node.content ?? [], ctx));
    case 'toggle': return details(node, ctx);
    case 'codeBlock': return codeBlock(textOf(node), str(a.language));
    case 'horizontalRule': return '---';
    case 'table': return table(node, ctx);
    case 'image':
    case 'audioNote': return media(node, ctx);
    case 'meetingRecording': return recording(node, ctx);
    case 'checklist': return [`**${escape(str(a.name) || 'Checklist')}**`, blocks(node.content ?? [], ctx)].filter(Boolean).join('\n');
    case 'decision': return decision(a);
    case 'tracker': return `**${escape(str(a.name) || 'Tracker')}**: ${Number(a.value) || 0} / ${Number(a.goal) || 0}`;
    case 'linkPreview': {
      const url = str(a.url);
      if (!url) return null;
      return [`[${escape(str(a.title) || url)}](${href(url)})`, escape(str(a.desc))].filter(Boolean).join('\n');
    }
    case 'objectEmbed': return typeof a.objectId === 'string' ? `[[${ctx.link(a.objectId, '')}]]` : null;
    case 'queryEmbed': {
      const name = typeof a.queryId === 'string' ? ctx.collectionName(a.queryId) : null;
      return name ? `*Collection: ${escape(name)}*` : null;
    }
    default: {
      // A node this build does not know: keep its words.
      const kids = node.content ?? [];
      if (!kids.length) return null;
      return kids.some(isInline) ? inline(kids, ctx) : blocks(kids, ctx);
    }
  }
}

const isInline = (n: Node): boolean => n.type === 'text' || n.type === 'hardBreak' || n.type === 'wikilink' || n.type === 'dueDate';

/** Each item: the marker on its first line, the rest indented under it (blank lines stay blank). */
function items(node: Node, marker: (i: number, item: Node) => string, ctx: MarkdownContext): string {
  return (node.content ?? []).map((item, i) => {
    const m = marker(i, item);
    const indent = ' '.repeat(m.startsWith('- [') ? 2 : m.length);
    const kids = item.content ?? [];
    // A list right under a line stays tight; a second paragraph needs a blank line to stay in the item.
    const body = kids.map((k, j) => (j === 0 ? '' : isList(k) ? '\n' : '\n\n') + (block(k, ctx) ?? '')).join('');
    return body.split('\n').map((line, j) => (j === 0 ? m + line : line ? indent + line : line)).join('\n');
  }).join('\n');
}

const isList = (n: Node): boolean => n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'taskList';

/** A toggle as HTML's `<details>`: GitHub, Obsidian and most Markdown readers show it closed, with its first line.
 *  Every device keeps its own open toggles, so `open` is never written. */
function details(node: Node, ctx: MarkdownContext): string {
  const [first, ...rest] = node.content ?? [];
  const body = blocks(rest, ctx);
  return ['<details>', `<summary>${inline(first?.content ?? [], ctx, true)}</summary>`, ...(body ? ['', body, ''] : []), '</details>'].join('\n');
}

const quote = (text: string): string => text.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');

function textOf(node: Node): string {
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(textOf).join('');
}

/** A fence one backtick longer than any run inside the code, so the code can't close it. */
function codeBlock(code: string, language: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${code}\n${fence}`;
}

function codeSpan(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((r) => r.length));
  const ticks = '`'.repeat(longest + 1);
  const pad = /^[` ]|[` ]$/.test(code) ? ' ' : '';
  return `${ticks}${pad}${code}${pad}${ticks}`;
}

const ALIGN: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };

/** A GFM table. Its first row is the header (GFM needs one); merged cells spread into empty ones. */
function table(node: Node, ctx: MarkdownContext): string | null {
  const grid: string[][] = [];
  const aligns: string[] = [];
  (node.content ?? []).forEach((row, r) => {
    grid[r] ??= [];
    let c = 0;
    for (const cell of row.content ?? []) {
      while (grid[r][c] !== undefined) c++; // taken by a cell above that spans down
      const across = Math.max(1, Number(cell.attrs?.colspan) || 1);
      const down = Math.max(1, Number(cell.attrs?.rowspan) || 1);
      for (let i = 0; i < down; i++) for (let j = 0; j < across; j++) (grid[r + i] ??= [])[c + j] = i || j ? '' : cellText(cell, ctx);
      aligns[c] ??= ALIGN[str(cell.attrs?.align)] ?? '---';
      c += across;
    }
  });
  const width = Math.max(0, ...grid.map((row) => row.length));
  if (!width) return null;
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const rows = grid.map((row) => line(Array.from({ length: width }, (_, i) => row[i] ?? '')));
  return [rows[0], line(Array.from({ length: width }, (_, i) => aligns[i] ?? '---')), ...rows.slice(1)].join('\n');
}

/** One line: the cell's blocks and line breaks as `<br>`, its pipes escaped.
 *  ponytail: a list or code block in a cell reads as its Markdown lines joined by `<br>`; GFM has nothing better. */
function cellText(cell: Node, ctx: MarkdownContext): string {
  const lines = (cell.content ?? []).map((b) => block(b, ctx) ?? '').filter(Boolean).join('<br>');
  // A hard break is the one backslash an even run of escaped ones can't explain; a list's newline has none.
  return escapePipes(lines.replace(/(\\*)\n+/g, (_, run: string) => `${run.slice(0, run.length - (run.length % 2))}<br>`));
}

/**
 * GFM splits a row at every pipe that follows an even run of backslashes (none counts). Text arrives with its own
 * backslashes doubled (`escape`), so its pipes get one more; a code span is raw, and its `\|` already holds.
 * ponytail: GFM drops that backslash inside code (`\|` reads `|`); no spelling keeps both.
 */
function escapePipes(cell: string): string {
  return cell.replace(/(\\*)\|/g, (_, run: string) => `${run}${run.length % 2 ? '' : '\\'}|`);
}

function media(node: Node, ctx: MarkdownContext): string | null {
  const a = node.attrs ?? {};
  const path = typeof a.attachmentId === 'string' ? ctx.file(a.attachmentId) : null;
  if (!path) return null;
  const name = str(a.alt) || str(a.title) || (node.type === 'image' ? '' : 'Audio note');
  const caption = str(a.caption);
  return `![${escape(name)}](${href(path)})${caption ? `\n*${escape(caption)}*` : ''}`;
}

function recording(node: Node, ctx: MarkdownContext): string | null {
  const a = node.attrs ?? {};
  const title = str(a.title) || 'Recording';
  const path = typeof a.attachmentId === 'string' ? ctx.file(a.attachmentId) : null;
  const moments = list<{ at?: string; title?: string; line?: string }>(a.moments)
    .map((m) => `- ${escape(str(m?.at))} **${escape(str(m?.title))}**${m?.line ? `: ${escape(str(m.line))}` : ''}`);
  const transcript = blocks(node.content ?? [], ctx);
  return [
    path ? `![${escape(title)}](${href(path)})` : `**${escape(title)}**`,
    escape(str(a.summary)),
    moments.join('\n'),
    // Obsidian folds this callout; elsewhere it reads as a quote.
    transcript ? `> [!quote]- Transcript\n${quote(transcript)}` : '',
  ].filter(Boolean).join('\n\n');
}

function decision(a: Record<string, unknown>): string {
  const options = list<{ id?: string; title?: string; pros?: unknown; cons?: unknown }>(a.options).map((o) => {
    const chosen = o?.id !== undefined && o.id === a.chosen ? ' (chosen)' : '';
    const points = [
      ...list<string>(o?.pros).filter((x) => typeof x === 'string' && x.trim()).map((x) => `  - Pro: ${escape(x)}`),
      ...list<string>(o?.cons).filter((x) => typeof x === 'string' && x.trim()).map((x) => `  - Con: ${escape(x)}`),
    ];
    return [`- **${escape(str(o?.title) || 'Option')}**${chosen}`, ...points].join('\n');
  });
  const why = str(a.why);
  const head = [`**${escape(str(a.name) || 'Decision')}**`, ...options].join('\n');
  return why ? `${head}\n\nWhy: ${escape(why)}` : head;
}

/** Spaces, parentheses and angle brackets would end a link's address early. */
function href(url: string): string {
  return url.replace(/[ ()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
}

/**
 * Backslash-escape what CommonMark, GFM or Obsidian would read as syntax: emphasis, code, links, HTML,
 * math ($), tags (#word), highlights (==), strikethrough (~~), comments (%%) and `_` at word edges.
 */
export function escape(text: string): string {
  return text
    .replace(/[\\`*[\]$]/g, '\\$&')
    .replace(/<(?=[A-Za-z/!?])/g, '\\<')
    .replace(/#(?=\S)/g, '\\#')
    .replace(/(==+|~~+|%%+)/g, (run) => run.replace(/./g, '\\$&'))
    .replace(/_/g, (u, i: number, s: string) => (/[\p{L}\p{N}]/u.test(s[i - 1] ?? '') && /[\p{L}\p{N}]/u.test(s[i + 1] ?? '') ? u : '\\_'));
}

/** A line that would start a heading, list or quote. */
const escapeLineStart = (line: string): string =>
  line.replace(/^#/, '\\#').replace(/^([-+])(?=\s|$)/, '\\$1').replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2').replace(/^>/, '\\>');

/** Inline content with marks opened and closed only where they change, spaces kept outside the delimiters. */
function inline(nodes: Node[], ctx: MarkdownContext, singleLine = false): string {
  let out = '';
  let active: Mark[] = [];
  let openedAt: number[] = []; // where each active mark's text starts in `out`
  const close = (keep: number) => {
    const trailing = out.match(/\s*$/)?.[0] ?? '';
    out = out.slice(0, out.length - trailing.length);
    for (let i = active.length - 1; i >= keep; i--) {
      const [open, shut] = delims(active[i]);
      // Nothing inside (spaces only): drop the pair instead of writing `****`.
      out = out.length === openedAt[i] ? out.slice(0, -open.length) : out + shut;
    }
    out += trailing;
    active = active.slice(0, keep);
    openedAt = openedAt.slice(0, keep);
  };
  for (const node of nodes) {
    const piece = inlinePiece(node, ctx, singleLine);
    if (piece === null) continue;
    const isCode = (node.marks ?? []).some((m) => m.type === 'code');
    // Whitespace looks the same with or without marks: leave them as they are.
    if (node.type === 'text' && !isCode && piece.trim() === '') { out += piece; continue; }
    const marks = sortedMarks(node.marks ?? []);
    let keep = 0;
    while (keep < active.length && keep < marks.length && sameMark(active[keep], marks[keep])) keep++;
    close(keep);
    const lead = keep < marks.length && !isCode ? (piece.match(/^\s*/)?.[0] ?? '') : '';
    out += lead;
    for (const m of marks.slice(keep)) {
      out += delims(m)[0];
      openedAt = [...openedAt, out.length];
    }
    active = marks;
    out += (isCode ? codeSpan(piece) : piece).slice(lead.length);
  }
  close(0);
  return out.split('\n').map(escapeLineStart).join('\n');
}

/** ' 🔁 every Monday' for a repeating pill, the Tasks-plugin form other Markdown apps read; '' otherwise. */
function repeatSuffix(attrs: Record<string, unknown>): string {
  const rule = pillRule(attrs);
  if (!rule) return '';
  const words = describeRule(rule);
  return ` 🔁 ${words.charAt(0).toLowerCase()}${words.slice(1)}`;
}

/** '⏰ 09:00 ' for a timed pill ('⏰ 09:00-09:45 ' with a length), before the date so the Tasks plugin still reads
 *  the date and rule at the end. */
function timePrefix(attrs: Record<string, unknown>): string {
  const time = pillTime(attrs);
  if (!time) return '';
  const duration = pillDuration(attrs);
  return duration ? `⏰ ${time}-${timeAt(minutesOf(time) + duration)} ` : `⏰ ${time} `;
}

/** A date pill as Markdown: `⏰ 09:30-10:00 📅 2026-12-10 🔁 every week`, which parseMarkdown reads back. */
export function dueDateText(attrs: Record<string, unknown>): string | null {
  return typeof attrs.date === 'string' && attrs.date ? `${timePrefix(attrs)}📅 ${attrs.date}${repeatSuffix(attrs)}` : null;
}

function inlinePiece(node: Node, ctx: MarkdownContext, singleLine: boolean): string | null {
  const a = node.attrs ?? {};
  switch (node.type) {
    case 'text': return (node.marks ?? []).some((m) => m.type === 'code') ? (node.text ?? '') : escape(node.text ?? '');
    case 'hardBreak': return singleLine ? ' ' : '\\\n';
    case 'wikilink': return `[[${ctx.link(typeof a.targetId === 'string' ? a.targetId : null, str(a.label))}]]`;
    case 'dueDate': return dueDateText(a);
    default: return node.content?.length ? inline(node.content, ctx, singleLine) : null;
  }
}

function sortedMarks(marks: Mark[]): Mark[] {
  const rank = (m: Mark) => MARK_ORDER.indexOf(m.type as (typeof MARK_ORDER)[number]);
  return marks.filter((m) => rank(m) >= 0).sort((x, y) => rank(x) - rank(y));
}

const sameMark = (x: Mark, y: Mark): boolean => x.type === y.type && (x.type !== 'link' || x.attrs?.href === y.attrs?.href);

function delims(m: Mark): [string, string] {
  if (m.type === 'link') return ['[', `](${href(str(m.attrs?.href))})`];
  return DELIMS[m.type] ?? ['', ''];
}
