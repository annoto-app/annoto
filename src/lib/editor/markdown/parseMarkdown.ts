import type { ProseMirrorJSON } from '../../../types/domain';
import { parseRepeatText } from '../../tasks/repeat';
import { pillAttrs } from '../repeatTodo';
import { isTime } from '../../tasks/time';
import { calloutNamed } from '../Callout';

/*
 * Markdown text → editor nodes, for pasting (markdownPaste.ts) and for importing notes (lib/import). Covers what chat
 * answers, READMEs, Obsidian and Annoto's own export (lib/export/markdown.ts) write: headings, paragraphs, bullet,
 * numbered and task lists (nested, with paragraphs and code inside an item), quotes, callouts (`> [!note]`), fenced code, rules, tables,
 * `<details>` (a toggle, its `<summary>` the first line); inline
 * bold, italic, strikethrough, highlight, underline, code, links, backslash escapes, 📅 due dates, their ⏰ times and 🔁 repeats. With a context it
 * also reads [[wikilinks]], ![[embeds]], images, relative links to other notes and #tags. Anything else (HTML,
 * footnotes) stays as the text it was.
 * ponytail: a line-based subset, not CommonMark; reach for a real parser if notes need more.
 */

type Node = ProseMirrorJSON;
type Mark = { type: string; attrs?: Record<string, unknown> };

/** What only the caller knows: where links and files point. Paste passes none, so they stay as text. */
export interface MarkdownReadContext {
  /** `[[target|alias]]`, or `![[target]]` when `embed`: an inline node (a wikilink) or a block (an image, an embed), null to keep the text. */
  wikilink?(target: string, alias: string | null, embed: boolean): Node | null;
  /** `![alt](src)` with a relative `src`: a block (an image, an audio note), null to keep the text. */
  file?(src: string, alt: string): Node | null;
  /** `[label](path)` with a relative `path` (another note): an inline node, null to keep the label as text. */
  relativeLink?(path: string, label: string): Node | null;
  /** Called for each `#tag` in the text; the tag stays in the text. */
  tag?(name: string): void;
  /** A line break inside a paragraph stays a break (Obsidian) instead of becoming a space (CommonMark). */
  lineBreaks?: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
/** The first line of a quote that is a callout in Obsidian and GitHub: `[!warning]`, maybe folded (`-`), maybe with a title. */
const CALLOUT = /^\[!([\w-]+)\][+-]?(?:\s+(.*))?$/;
/** `<details>` or `<details open>` starting a line, maybe with its `<summary>` after it; `</details>` on a line of its own. */
const DETAILS_OPEN = /^\s{0,3}<details(?:\s[^>]*)?>\s*(.*)$/i;
const DETAILS_CLOSE = /^\s*<\/details>\s*$/i;
const SUMMARY = /^\s*<summary>(.*?)<\/summary>\s*(.*)$/i;
const LIST_ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
/** `[ ]` open, `[x]` done, `[/]` doing (the Obsidian Tasks convention Annoto's export writes). */
const TASK_BOX = /^\[([ xX/])\](?:\s+(.*))?$/;
/** One cell of a table's delimiter row: `---`, `:---`, `---:`, `:---:`. */
const DELIMITER_CELL = /^:?-+:?$/;
const LINE_BREAK = /<br\s*\/?>/gi;
/** The editor has three heading levels; deeper ones become the smallest. */
const MAX_HEADING = 3;
/** Links that may open: never `javascript:` or a file. */
const SAFE_HREF = /^(https?:\/\/|mailto:)/i;
/** An address with a scheme (`https:`, `obsidian:`) or a domain: not a path inside the folder. */
const EXTERNAL = /^([a-z][a-z\d+.-]*:|\/\/)/i;
const INLINE_TYPES = new Set(['text', 'hardBreak', 'wikilink', 'dueDate']);

/** A repeat in words, up to the next Tasks-plugin sign or the line's end: `every 2 weeks on Monday`. */
const REPEAT_WORDS = String.raw`[^\n📅⏳🛫✅⏫🔼🔽🔺]*?[^\s📅⏳🛫✅⏫🔼🔽🔺](?=\s*(?:[📅⏳🛫✅⏫🔼🔽🔺]|\n|$))`;
const DEST = String.raw`(<[^>\n]*>|[^)\s]+)(?:\s+"[^"\n]*")?`;
/** Text between two delimiters: no space just inside them (`** a **` is not bold), escapes kept for the inner pass. */
const EDGED = String.raw`(?:\\.|[^\s\\])(?:(?:\\.|[^\\])*?(?:\\.|[^\s\\]))?`;
/** Annoto's export writes a to-do's time right before its date: `⏰ 09:30 📅 2026-12-10`. */
const TIME_BEFORE_DATE = /⏰[ \t]?(\d{2}:\d{2})[ \t]+$/u;

const INLINE = new RegExp([
  String.raw`\\(\n|[!-\/:-@\[-\x60{-~])`, // 1 a backslash escape or a hard break
  String.raw`(\x60+)([^\x60]|[^\x60][\s\S]*?[^\x60])\2(?!\x60)`, // 2-3 code
  String.raw`(!?)\[\[([^\]\n]+?)\]\]`, // 4-5 wikilink or embed
  String.raw`!\[((?:\\.|[^\]\\\n])*)\]\(\s*${DEST}\s*\)`, // 6-7 image
  String.raw`\[((?:\\.|[^\]\\\n])+)\]\(\s*${DEST}\s*\)`, // 8-9 link
  String.raw`<((?:https?:\/\/|mailto:)[^>\s]+)>`, // 10 autolink
  String.raw`<u>([\s\S]+?)<\/u>`, // 11 underline
  // `**bold *both***`: the bold closes on the last two stars of a run.
  String.raw`\*\*(${EDGED})\*\*(?!\*)`, // 12 bold
  String.raw`(?<![\p{L}\p{N}_])__(${EDGED})__(?![\p{L}\p{N}_])`, // 13 bold
  String.raw`~~(${EDGED})~~`, // 14 strikethrough
  String.raw`==(${EDGED})==`, // 15 highlight
  String.raw`\*((?:\\.|[^*\s\\])(?:(?:\\.|[^*\\])*(?:\\.|[^*\s\\]))?)\*`, // 16 italic
  String.raw`(?<![\p{L}\p{N}_])_((?:\\.|[^_\s\\])(?:(?:\\.|[^_\\])*(?:\\.|[^_\s\\]))?)_(?![\p{L}\p{N}_])`, // 17 italic
  String.raw`📅\s?(\d{4}-\d{2}-\d{2})(?:\s+🔁\s?(${REPEAT_WORDS}))?`, // 18 due date, 19 its repeat (Annoto's export)
  String.raw`(?<![\p{L}\p{N}_&\/\\#])#([\p{L}\p{N}_\/-]*[\p{L}_\/-][\p{L}\p{N}_\/-]*)`, // 20 tag
  String.raw`(https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]*_~])`, // 21 bare address
  String.raw`🔁\s?(${REPEAT_WORDS})\s+📅\s?(\d{4}-\d{2}-\d{2})`, // 22 repeat, 23 date (the Obsidian Tasks order)
].join('|'), 'gu');

/** Adds `mark` to each text node; an inner mark of the same type (an address inside a link's label) gives way to it. */
const withMark = (nodes: Node[], mark: Mark): Node[] =>
  nodes.map((n) => (n.type === 'text' ? { ...n, marks: [...((n.marks as Mark[] | undefined) ?? []).filter((x) => x.type !== mark.type), mark] } : n));

/** `<a b.md>` → `a b.md`. */
const bare = (raw: string): string => (raw.startsWith('<') ? raw.slice(1, -1) : raw);

/** A path inside the folder, `%20` read as a space (export writes spaces that way). */
function decodedPath(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Inline Markdown → text nodes with marks, plus wikilinks, due dates and (with a context) image or embed blocks. */
export function parseInline(value: string, ctx: MarkdownReadContext = {}): Node[] {
  const out: Node[] = [];
  const plain = (t: string) => {
    t.split('\n').forEach((part, i) => {
      if (i > 0) {
        if (ctx.lineBreaks) out.push({ type: 'hardBreak' });
        else part = ` ${part}`;
      }
      if (part) out.push({ type: 'text', text: part });
    });
  };
  const marked = (inner: string, mark: Mark) => out.push(...withMark(parseInline(inner, ctx), mark));
  let last = 0;
  for (const m of value.matchAll(INLINE)) {
    const whole = m[0];
    const before = value.slice(last, m.index);
    const timed = m[18] !== undefined || m[23] !== undefined ? TIME_BEFORE_DATE.exec(before) : null;
    const time = timed && isTime(timed[1]) ? timed[1] : null;
    plain(time && timed ? before.slice(0, timed.index) : before);
    last = m.index + whole.length;
    if (m[1] !== undefined) {
      if (m[1] === '\n') out.push({ type: 'hardBreak' });
      else plain(m[1]);
    } else if (m[2] !== undefined) {
      const code = /^ .*[^ ].* $/s.test(m[3]) ? m[3].slice(1, -1) : m[3];
      out.push({ type: 'text', text: code.replace(/\n/g, ' '), marks: [{ type: 'code' }] });
    } else if (m[5] !== undefined) {
      const [target, alias] = splitWikilink(m[5]);
      const node = ctx.wikilink?.(target, alias, m[4] === '!') ?? null;
      if (node) out.push(node);
      else plain(whole);
    } else if (m[7] !== undefined) {
      const src = bare(m[7]);
      const alt = unescape(m[6]);
      const node = EXTERNAL.test(src) ? null : (ctx.file?.(decodedPath(src), alt) ?? null);
      if (node) out.push(node);
      else if (SAFE_HREF.test(src)) marked(alt || src, { type: 'link', attrs: { href: src } });
      else plain(whole);
    } else if (m[9] !== undefined) {
      const href = bare(m[9]);
      if (SAFE_HREF.test(href)) { marked(m[8], { type: 'link', attrs: { href } }); continue; }
      const node = EXTERNAL.test(href) ? null : (ctx.relativeLink?.(decodedPath(href), unescape(m[8])) ?? null);
      if (node) out.push(node);
      else if (ctx.relativeLink) out.push(...parseInline(m[8], ctx)); // a note's link to a file Annoto can't hold: its words
      else plain(whole);
    } else if (m[10] !== undefined) {
      out.push({ type: 'text', text: m[10], marks: [{ type: 'link', attrs: { href: m[10] } }] });
    } else if (m[11] !== undefined) marked(m[11], { type: 'underline' });
    else if (m[12] !== undefined || m[13] !== undefined) marked(m[12] ?? m[13], { type: 'bold' });
    else if (m[14] !== undefined) marked(m[14], { type: 'strike' });
    else if (m[15] !== undefined) marked(m[15], { type: 'highlight' });
    else if (m[16] !== undefined || m[17] !== undefined) marked(m[16] ?? m[17], { type: 'italic' });
    else if (m[18] !== undefined || m[23] !== undefined) {
      const date = m[18] ?? m[23];
      const words = m[19] ?? m[22];
      // Read from the date: `every week` repeats on its weekday.
      const rule = words ? parseRepeatText(words, date) : null;
      out.push({ type: 'dueDate', attrs: rule || time ? pillAttrs(date, '', rule, time) : { date, label: '' } });
      if (words && !rule) plain(` 🔁 ${words}`);
    } else if (m[20] !== undefined) {
      ctx.tag?.(m[20]);
      plain(whole);
    } else out.push({ type: 'text', text: m[21], marks: [{ type: 'link', attrs: { href: m[21] } }] });
  }
  plain(value.slice(last));
  return mergeText(out);
}

/** Neighbouring plain runs as one text node. */
function mergeText(nodes: Node[]): Node[] {
  return nodes.reduce<Node[]>((acc, n) => {
    const prev = acc[acc.length - 1];
    if (n.type === 'text' && !n.marks && prev?.type === 'text' && !prev.marks) return [...acc.slice(0, -1), { ...prev, text: prev.text + (n.text ?? '') }];
    return [...acc, n];
  }, []);
}

/** Backslash escapes only, for text that is not parsed further (an image's alt, a link's label). */
const unescape = (text: string): string => text.replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** `Note#Heading|Alias` → [`Note#Heading`, `Alias`]. A `\|` (a link inside a table) splits too. */
function splitWikilink(inner: string): [string, string | null] {
  const bar = inner.search(/\\?\|/);
  if (bar < 0) return [inner.trim(), null];
  const alias = inner.slice(inner.indexOf('|', bar) + 1).trim();
  return [inner.slice(0, bar).trim(), alias || null];
}

const isBlank = (n: Node): boolean => (n.type === 'text' && !(n.text ?? '').trim()) || n.type === 'hardBreak';

/** Inline nodes → `type` blocks, with any block a context made (an image, an embed) between them on its own. */
function textblocks(type: string, text: string, ctx: MarkdownReadContext, attrs?: Record<string, unknown>): Node[] {
  const out: Node[] = [];
  let run: Node[] = [];
  // The text either side of a block loses the spaces that stood next to it.
  const flush = () => {
    while (run.length && isBlank(run[0])) run.shift();
    while (run.length && isBlank(run[run.length - 1])) run.pop();
    const edge = (n: Node | undefined, trim: (s: string) => string) => (n?.type === 'text' ? { ...n, text: trim(n.text ?? '') } : n);
    if (run.length) run = [edge(run[0], (s) => s.trimStart())!, ...run.slice(1)];
    if (run.length) run = [...run.slice(0, -1), edge(run[run.length - 1], (s) => s.trimEnd())!];
    if (run.length) out.push({ type, ...(attrs ? { attrs } : {}), content: run });
    run = [];
  };
  const nodes = parseInline(text, ctx);
  if (nodes.every((n) => INLINE_TYPES.has(n.type))) {
    return [{ type, ...(attrs ? { attrs } : {}), ...(nodes.length ? { content: nodes } : {}) }];
  }
  for (const n of nodes) {
    if (INLINE_TYPES.has(n.type)) { run.push(n); continue; }
    flush();
    out.push(n);
  }
  flush();
  return out;
}

/** Columns of leading whitespace, a tab to the next multiple of four. */
function indentOf(line: string): number {
  let cols = 0;
  for (const c of line) {
    if (c === ' ') cols++;
    else if (c === '\t') cols += 4 - (cols % 4);
    else break;
  }
  return cols;
}

/** `line` without up to `cols` columns of leading whitespace. */
function dedent(line: string, cols: number): string {
  let at = 0;
  let i = 0;
  while (i < line.length && at < cols) {
    const width = line[i] === ' ' ? 1 : line[i] === '\t' ? 4 - (at % 4) : 0;
    if (!width) break;
    if (at + width > cols) return ' '.repeat(at + width - cols) + line.slice(i + 1);
    at += width;
    i++;
  }
  return line.slice(i);
}

type ListKind = 'bulletList' | 'orderedList' | 'taskList';

interface ItemHead {
  indent: number;
  /** Where the item's text starts: lines indented this far belong to it. */
  col: number;
  kind: ListKind;
  start: number;
  state: 'open' | 'doing' | 'done';
  text: string;
}

function itemHead(line: string): ItemHead | null {
  const m = LIST_ITEM.exec(line);
  if (!m) return null;
  const indent = indentOf(m[1]);
  const text = m[3] ?? '';
  const col = indent + m[2].length + 1;
  if (/\d/.test(m[2])) return { indent, col, kind: 'orderedList', start: parseInt(m[2], 10), state: 'open', text };
  const box = TASK_BOX.exec(text);
  if (!box) return { indent, col, kind: 'bulletList', start: 1, state: 'open', text };
  const state = box[1] === ' ' ? 'open' : box[1] === '/' ? 'doing' : 'done';
  return { indent, col, kind: 'taskList', start: 1, state, text: box[2] ?? '' };
}

/** The item at lines[i] and the lines under it (indented, or a lazy continuation of its text), dedented. */
function collectItem(lines: string[], i: number, head: ItemHead): [string[], number] {
  const body = [head.text];
  let j = i + 1;
  let afterBlank = false;
  for (; j < lines.length; j++) {
    const line = lines[j];
    if (!line.trim()) { body.push(''); afterBlank = true; continue; }
    const indent = indentOf(line);
    const sub = itemHead(line);
    if (indent >= head.col || (sub && indent > head.indent)) body.push(dedent(line, Math.min(indent, head.col)));
    else if (!afterBlank && !sub && !startsBlock(line) && !tableAt(lines, j)) body.push(line.trim());
    else break;
    afterBlank = false;
  }
  // Blank lines at the end separate the item from what follows.
  while (body.length > 1 && body[body.length - 1] === '') { body.pop(); j--; }
  return [body, j];
}

function listItem(head: ItemHead, body: string[], ctx: MarkdownReadContext): Node {
  const blocks = parseMarkdown(body.join('\n'), ctx);
  const content = blocks[0]?.type === 'paragraph' ? blocks : [{ type: 'paragraph' }, ...blocks];
  return head.kind === 'taskList'
    ? { type: 'taskItem', attrs: { checked: head.state === 'done', state: head.state }, content }
    : { type: 'listItem', content };
}

/** Consecutive items of one kind, from lines[i]; blank lines between them keep the list going. */
function list(lines: string[], i: number, first: ItemHead, ctx: MarkdownReadContext): [Node, number] {
  const items: Node[] = [];
  let head: ItemHead | null = first;
  while (head && head.kind === first.kind) {
    const [body, next] = collectItem(lines, i, head);
    items.push(listItem(head, body, ctx));
    let k = next;
    while (k < lines.length && !lines[k].trim()) k++;
    head = k < lines.length ? itemHead(lines[k]) : null;
    i = head?.kind === first.kind ? k : next;
  }
  const attrs = first.kind === 'orderedList' && first.start !== 1 ? { attrs: { start: first.start } } : {};
  return [{ type: first.kind, ...attrs, content: items }, i];
}

/** Markdown text → the editor's block nodes. */
export function parseMarkdown(text: string, ctx: MarkdownReadContext = {}): Node[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: Node[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      const [, marker, language] = fence;
      const closes = (l: string) => l.trim().length >= marker.length && l.trim() === marker[0].repeat(l.trim().length);
      const body: string[] = [];
      for (i++; i < lines.length && !closes(lines[i]); i++) body.push(lines[i]);
      i++; // the closing fence, if any
      const code = body.join('\n');
      out.push({ type: 'codeBlock', attrs: { language: language || null }, ...(code ? { content: [{ type: 'text', text: code }] } : {}) });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push(...textblocks('heading', heading[2], { ...ctx, lineBreaks: false }, { level: Math.min(heading[1].length, MAX_HEADING) }));
      i++;
      continue;
    }
    if (RULE.test(line)) { out.push({ type: 'horizontalRule' }); i++; continue; }
    const aligns = tableAt(lines, i);
    if (aligns) {
      const [node, next] = buildTable(lines, i, aligns, ctx);
      out.push(node);
      i = next;
      continue;
    }
    if (DETAILS_OPEN.test(line)) {
      const [node, next] = details(lines, i, ctx);
      out.push(node);
      i = next;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) inner.push(QUOTE.exec(lines[i])![1]);
      out.push(quote(inner, ctx));
      continue;
    }
    const head = itemHead(line);
    if (head) {
      const [node, next] = list(lines, i, head, ctx);
      out.push(node);
      i = next;
      continue;
    }
    // A paragraph runs to the next blank line or block. Two spaces at a line's end are a break, as in Markdown.
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !startsBlock(lines[i]) && !tableAt(lines, i); i++) {
      para.push(/ {2,}$/.test(lines[i]) && i + 1 < lines.length ? `${lines[i].trim()}\\` : lines[i].trim());
    }
    out.push(...textblocks('paragraph', para.join('\n'), ctx));
  }
  return out;
}

function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || DETAILS_OPEN.test(line) || itemHead(line) !== null;
}

/** The lines of a quote or callout without their `>`. A callout's title becomes its first line, in bold. */
function quote(inner: string[], ctx: MarkdownReadContext): Node {
  const [, name, title] = CALLOUT.exec(inner[0].trim()) ?? [];
  const kind = name ? calloutNamed(name) : null;
  const content = [
    ...(title ? textblocks('paragraph', title, ctx).map(inBold) : []),
    ...parseMarkdown((name ? inner.slice(1) : inner).join('\n'), ctx),
  ];
  return { type: 'blockquote', ...(kind ? { attrs: { callout: kind } } : {}), content: content.length ? content : [{ type: 'paragraph' }] };
}

/** The same line with its words in bold; code keeps its own look (it takes no other mark). */
function inBold(line: Node): Node {
  if (line.type !== 'paragraph' || !line.content) return line;
  return { ...line, content: line.content.map((n) => {
    const marks = n.marks ?? [];
    return n.type !== 'text' || marks.some((m) => m.type === 'bold' || m.type === 'code') ? n : { ...n, marks: [...marks, { type: 'bold' }] };
  }) };
}

/** A toggle from the `<details>` at lines[i] to its `</details>` (a nested one counts), or to the end. Its `<summary>`
 *  is the first line; without one, the first paragraph is. Returns the toggle and the line after it. */
function details(lines: string[], i: number, ctx: MarkdownReadContext): [Node, number] {
  const inner = [DETAILS_OPEN.exec(lines[i])![1]];
  let depth = 1;
  let j = i + 1;
  for (; j < lines.length; j++) {
    if (DETAILS_OPEN.test(lines[j])) depth++;
    else if (DETAILS_CLOSE.test(lines[j]) && --depth === 0) break;
    inner.push(lines[j]);
  }
  const at = inner.findIndex((l) => l.trim());
  const summary = at < 0 ? null : SUMMARY.exec(inner[at]);
  if (summary) inner.splice(at, 1, summary[2]);
  const body = parseMarkdown(inner.join('\n'), ctx);
  const first = summary ? textblocks('paragraph', summary[1], { ...ctx, lineBreaks: false })[0] : null;
  const content = first?.type === 'paragraph' ? [first, ...body] : body[0]?.type === 'paragraph' ? body : [{ type: 'paragraph' }, ...body];
  return [{ type: 'toggle', content }, j + 1];
}

/** A table row's cells: the outer pipes are optional, `\|` is a pipe inside a cell. */
function rowCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  return text.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

type Align = 'left' | 'center' | 'right' | null;

/** The columns' alignments when lines[i] is a table's header row and the next line its delimiter row, else null. */
function tableAt(lines: string[], i: number): Align[] | null {
  const header = lines[i];
  const delimiter = lines[i + 1];
  if (delimiter === undefined || !header.includes('|') || !delimiter.includes('|')) return null;
  const marks = rowCells(delimiter);
  if (!marks.every((c) => DELIMITER_CELL.test(c)) || marks.length !== rowCells(header).length) return null;
  return marks.map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : c.startsWith(':') ? 'left' : null));
}

/** A cell's text: inline Markdown, `<br>` a line break (as Markdown export writes a cell's lines). An image a context
 *  makes sits in the cell on its own. */
function tableCell(type: string, text: string, align: Align, ctx: MarkdownReadContext): Node {
  const content = textblocks('paragraph', text.replace(LINE_BREAK, '\n'), { ...ctx, lineBreaks: true });
  return { type, ...(align ? { attrs: { align } } : {}), content: content.length ? content : [{ type: 'paragraph' }] };
}

/** A GFM table from its header row at lines[i]. Body rows run to a blank line or a line with no pipe; a short row gets
 *  empty cells, a long one loses its extra cells (as GitHub reads them). Returns the table and where it stopped. */
function buildTable(lines: string[], i: number, aligns: Align[], ctx: MarkdownReadContext): [Node, number] {
  const row = (line: string, type: string): Node => {
    const cells = rowCells(line);
    return { type: 'tableRow', content: aligns.map((align, c) => tableCell(type, cells[c] ?? '', align, ctx)) };
  };
  const rows = [row(lines[i], 'tableHeader')];
  for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|') && !startsBlock(lines[i]); i++) rows.push(row(lines[i], 'tableCell'));
  return [{ type: 'table', content: rows }, i];
}

/** Whether pasted text is worth reading as Markdown: a block marker on some line, a table, or a Markdown link. */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r?\n/);
  return lines.some((l, i) => startsBlock(l) || tableAt(lines, i) !== null) || /\[[^\]\n]+\]\((https?:\/\/|mailto:)[^)\s]+\)/i.test(text);
}
