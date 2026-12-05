import type { ProseMirrorJSON } from '../../../types/domain';

/*
 * Markdown text → editor nodes, for pasting (markdownPaste.ts). Covers what chat answers and READMEs use: headings,
 * paragraphs, bullet, numbered and task lists (nested by indent), quotes, fenced code, rules, GFM tables; inline bold,
 * italic, strikethrough, code and links. Anything else (HTML) stays as the text it was.
 * ponytail: a line-based subset, not CommonMark; reach for a real parser if pastes need more.
 */

type Mark = { type: string; attrs?: Record<string, unknown> };

const FENCE = /^\s*(```|~~~)\s*([\w+-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TASK = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
/** One cell of a table's delimiter row: `---`, `:---`, `---:`, `:---:`. */
const DELIMITER_CELL = /^:?-+:?$/;
const LINE_BREAK = /<br\s*\/?>/i;
/** The editor has three heading levels; deeper ones become the smallest. */
const MAX_HEADING = 3;
/** Links that may open: never `javascript:` or a file. */
const SAFE_HREF = /^(https?:\/\/|mailto:)/i;

const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*([^*\s](?:[^*]*[^*\s])?)\*|(?<![\p{L}\p{N}_])_([^_\s](?:[^_]*[^_\s])?)_(?![\p{L}\p{N}_])/gu;

const withMark = (nodes: ProseMirrorJSON[], mark: Mark): ProseMirrorJSON[] =>
  nodes.map((n) => (n.type === 'text' ? { ...n, marks: [...((n.marks as Mark[] | undefined) ?? []), mark] } : n));

/** Inline Markdown → text nodes with marks. Marks nest: **bold with a [link](https://…)**. */
export function parseInline(value: string): ProseMirrorJSON[] {
  const out: ProseMirrorJSON[] = [];
  const plain = (t: string) => { if (t) out.push({ type: 'text', text: t }); };
  let last = 0;
  for (const m of value.matchAll(INLINE)) {
    const [whole, code, label, href, bold, bold2, strike, italic, italic2] = m;
    plain(value.slice(last, m.index));
    last = m.index + whole.length;
    if (code !== undefined) out.push({ type: 'text', text: code, marks: [{ type: 'code' }] });
    else if (label !== undefined) out.push(...(SAFE_HREF.test(href) ? withMark(parseInline(label), { type: 'link', attrs: { href } }) : [{ type: 'text', text: whole }]));
    else if (bold !== undefined || bold2 !== undefined) out.push(...withMark(parseInline(bold ?? bold2), { type: 'bold' }));
    else if (strike !== undefined) out.push(...withMark(parseInline(strike), { type: 'strike' }));
    else out.push(...withMark(parseInline(italic ?? italic2), { type: 'italic' }));
  }
  plain(value.slice(last));
  return out;
}

const textblock = (type: string, text: string, attrs?: Record<string, unknown>): ProseMirrorJSON => {
  const content = parseInline(text);
  return { type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) };
};

interface Item {
  indent: number;
  kind: 'bulletList' | 'orderedList' | 'taskList';
  text: string;
  checked: boolean;
  start: number;
}

function listItemOf(line: string): Item | null {
  const task = TASK.exec(line);
  if (task) return { indent: task[1].length, kind: 'taskList', text: task[3], checked: task[2] !== ' ', start: 1 };
  const bullet = BULLET.exec(line);
  if (bullet) return { indent: bullet[1].length, kind: 'bulletList', text: bullet[2], checked: false, start: 1 };
  const ordered = ORDERED.exec(line);
  if (ordered) return { indent: ordered[1].length, kind: 'orderedList', text: ordered[3], checked: false, start: Number(ordered[2]) };
  return null;
}

/** One list from items[i] at its indent; deeper items nest in the item before them. Returns the list and where it stopped. */
function buildList(items: Item[], i: number): [ProseMirrorJSON, number] {
  const { indent, kind, start } = items[i];
  const children: ProseMirrorJSON[] = [];
  while (i < items.length && items[i].indent >= indent) {
    const item = items[i];
    if (item.indent > indent && children.length > 0) {
      const [nested, next] = buildList(items, i);
      const parent = children[children.length - 1];
      children[children.length - 1] = { ...parent, content: [...(parent.content ?? []), nested] };
      i = next;
      continue;
    }
    if (item.kind !== kind) break;
    const paragraph = textblock('paragraph', item.text);
    children.push(kind === 'taskList'
      ? { type: 'taskItem', attrs: { checked: item.checked, state: item.checked ? 'done' : 'open' }, content: [paragraph] }
      : { type: 'listItem', content: [paragraph] });
    i++;
  }
  return [{ type: kind, ...(kind === 'orderedList' && start !== 1 ? { attrs: { start } } : {}), content: children }, i];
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

/** A cell's text: inline Markdown, `<br>` a line break (as Markdown export writes a cell's lines). */
function tableCell(type: string, text: string, align: Align): ProseMirrorJSON {
  const content = text.split(LINE_BREAK).flatMap((part, k) => [...(k ? [{ type: 'hardBreak' }] : []), ...parseInline(part)]);
  return { type, ...(align ? { attrs: { align } } : {}), content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
}

/** A GFM table from its header row at lines[i]. Body rows run to a blank line or a line with no pipe; a short row gets
 *  empty cells, a long one loses its extra cells (as GitHub reads them). Returns the table and where it stopped. */
function buildTable(lines: string[], i: number, aligns: Align[]): [ProseMirrorJSON, number] {
  const row = (line: string, type: string): ProseMirrorJSON => {
    const cells = rowCells(line);
    return { type: 'tableRow', content: aligns.map((align, c) => tableCell(type, cells[c] ?? '', align)) };
  };
  const rows = [row(lines[i], 'tableHeader')];
  for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|') && !startsBlock(lines[i]); i++) rows.push(row(lines[i], 'tableCell'));
  return [{ type: 'table', content: rows }, i];
}

/** Markdown text → the editor's block nodes. */
export function parseMarkdown(text: string): ProseMirrorJSON[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ProseMirrorJSON[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      i++; // the closing fence, if any
      const code = body.join('\n');
      out.push({ type: 'codeBlock', attrs: { language: fence[2] || null }, ...(code ? { content: [{ type: 'text', text: code }] } : {}) });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push(textblock('heading', heading[2], { level: Math.min(heading[1].length, MAX_HEADING) }));
      i++;
      continue;
    }
    if (RULE.test(line)) { out.push({ type: 'horizontalRule' }); i++; continue; }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) inner.push(QUOTE.exec(lines[i])![1]);
      const content = parseMarkdown(inner.join('\n'));
      out.push({ type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] });
      continue;
    }
    const aligns = tableAt(lines, i);
    if (aligns) {
      const [table, next] = buildTable(lines, i, aligns);
      out.push(table);
      i = next;
      continue;
    }
    if (listItemOf(line)) {
      const items: Item[] = [];
      for (; i < lines.length; i++) {
        const item = listItemOf(lines[i]);
        if (item) { items.push(item); continue; }
        // An indented line under an item carries on its text.
        if (items.length && /^\s{2,}\S/.test(lines[i])) { items[items.length - 1].text += ` ${lines[i].trim()}`; continue; }
        break;
      }
      for (let j = 0; j < items.length;) {
        const [list, next] = buildList(items, j);
        out.push(list);
        j = next;
      }
      continue;
    }
    // A paragraph runs to the next blank line or block; its lines join with a space, as Markdown reads them.
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !startsBlock(lines[i]) && !tableAt(lines, i); i++) para.push(lines[i].trim());
    out.push(textblock('paragraph', para.join(' ')));
  }
  return out;
}

function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || listItemOf(line) !== null;
}

/** Whether pasted text is worth reading as Markdown: a block marker on some line, a table, or a Markdown link. */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r?\n/);
  return lines.some((l, i) => startsBlock(l) || tableAt(lines, i) !== null) || /\[[^\]\n]+\]\((https?:\/\/|mailto:)[^)\s]+\)/i.test(text);
}
