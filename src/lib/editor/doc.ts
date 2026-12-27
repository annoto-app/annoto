import type { Block, BlockContent, ProseMirrorJSON } from '../../types/domain';
import { emptyDoc } from './content';
import { newId } from '../db/ids';
import type { TaskState } from '../tasks/types';
import { asTaskState } from '../tasks/types';
import { applyRepeat, pillRule, pillTime, todoPill, withDue } from './repeatTodo';
import { formatRule } from '../tasks/repeat';
import { formatDueLabel } from '../tasks/format';
import { extractLinkEdges } from './wikilink';

type PMNode = ProseMirrorJSON;

/** Plain text of a whole doc: text nodes + wikilink labels, one line per top-level block. */
export function docPlainText(doc: PMNode): string {
  const lines = (doc.content ?? []).map((block) => blockText(block).trim()).filter((l) => l.length > 0);
  return lines.join('\n');
}

function blockText(node: PMNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'wikilink') return String(node.attrs?.label ?? '');
  if (node.type === 'objectEmbed') return '[embedded object]';
  // Note blocks: their words live in attrs — count them as text so search finds
  // them and a note holding only a block is never "blank" (isBlankDoc).
  if (node.type === 'decision') {
    const opts = Array.isArray(node.attrs?.options) ? (node.attrs.options as { title?: string }[]) : [];
    return [node.attrs?.name, ...opts.map((o) => o?.title), node.attrs?.why].filter(Boolean).join(' ');
  }
  if (node.type === 'tracker') return String(node.attrs?.name ?? 'Tracker');
  if (node.type === 'linkPreview') return String(node.attrs?.title || node.attrs?.url || '');
  if (node.type === 'image' || node.type === 'audioNote') {
    const words = [node.attrs?.title, node.attrs?.caption].filter(Boolean).join(' ');
    // An unnamed saved file still counts as content, so a note holding only it is never "blank".
    return words || (node.attrs?.attachmentId ? (node.type === 'image' ? '[image]' : '[audio note]') : '');
  }
  if (node.type === 'meetingRecording') {
    const moments = Array.isArray(node.attrs?.moments) ? (node.attrs.moments as { title?: string; line?: string }[]) : [];
    const turns = (node.content ?? []).map(blockText).filter(Boolean).join(' ');
    return [node.attrs?.title, node.attrs?.summary, ...moments.map((m) => [m?.title, m?.line].filter(Boolean).join(' ')), turns]
      .filter(Boolean).join(' ') || (node.attrs?.attachmentId ? '[recording]' : '');
  }
  if (node.type === 'checklist') return [node.attrs?.name, ...(node.content ?? []).map(blockText)].filter(Boolean).join(' ');
  if (node.type === 'table') {
    // One line per row, cells apart, so a row reads as a row in search results and for an AI.
    const cell = (c: PMNode) => (c.content ?? []).map(blockText).join(' ');
    return (node.content ?? []).map((row) => (row.content ?? []).map(cell).join(' | ')).join('\n');
  }
  // A paragraph's pieces run together; a list's items (or a quote's paragraphs) are lines, so the last word of one
  // and the first of the next stay two words for search.
  return (node.content ?? []).map(blockText).join(TEXTBLOCKS.has(node.type) ? '' : '\n');
}

const TEXTBLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);

export interface DocTodo {
  taskId: string;
  text: string;
  state: TaskState;
  date: string | null;
  /** Its repeat rule as stored (RRULE subset, see lib/tasks/repeat); null when it does not repeat. */
  repeat: string | null;
  /** Its time of day, 'HH:MM' (lib/tasks/time); null when its date has none. */
  time: string | null;
}

/** Walk the doc for taskItem nodes (recurses into nested taskLists). */
export function extractTodos(doc: PMNode): DocTodo[] {
  const out: DocTodo[] = [];
  walk(doc, (node) => {
    if (node.type === 'taskItem') {
      // Its own pill: a nested todo's date never leaks to the parent.
      const pill = todoPill(node);
      const d = pill?.attrs?.date;
      const rule = pillRule(pill?.attrs);
      out.push({
        taskId: String(node.attrs?.id ?? ''),
        // Its first line: notes and nested todos under it are not its name.
        text: (node.content?.[0] ? blockText(node.content[0]) : '').trim(),
        state: asTaskState(node.attrs?.state, node.attrs?.checked),
        // A malformed pill (missing date attr) must yield null, not the string "null".
        date: typeof d === 'string' && d.length > 0 ? d : null,
        repeat: rule ? formatRule(rule) : null,
        time: typeof d === 'string' && d.length > 0 ? pillTime(pill?.attrs) : null,
      });
    }
  });
  return out;
}

function findDueDateStopAtTaskItem(node: PMNode): string | null {
  if (node.type === 'dueDate') {
    const d = node.attrs?.date;
    // A malformed pill (missing date attr) must yield null, not the string "null".
    return typeof d === 'string' && d.length > 0 ? d : null;
  }
  // Do not descend into nested taskItems — their dates belong to them.
  if (node.type === 'taskItem') return null;
  for (const child of node.content ?? []) {
    const found = findDueDateStopAtTaskItem(child);
    if (found !== null) return found;
  }
  return null;
}

export interface DatedLine { text: string; date: string; }

/** Every line (paragraph, heading) holding a `dueDate` pill outside a to-do — a to-do's date makes it a task instead. */
export function extractDatedLines(doc: PMNode): DatedLine[] {
  const out: DatedLine[] = [];
  const visit = (node: PMNode): void => {
    if (node.type === 'taskItem') return;
    if (node.type === 'paragraph' || node.type === 'heading') {
      const date = findDueDateStopAtTaskItem(node);
      if (date) out.push({ text: blockText(node).trim(), date });
      return;
    }
    (node.content ?? []).forEach(visit);
  };
  visit(doc);
  return out;
}

function walk(node: PMNode, visit: (n: PMNode) => void): void {
  visit(node);
  for (const child of node.content ?? []) walk(child, visit);
}

const SNIPPET_MAX = 140;

export interface BacklinkMention {
  text: string;
  /** Nearest top-level heading above the citing block; null before any heading
   *  (or when the citation is the heading itself). */
  section: string | null;
}

/** Every top-level block that cites `targetId`, in document order, with the
 *  section (heading) it sits under. */
export function backlinkMentions(doc: PMNode, targetId: string): BacklinkMention[] {
  const out: BacklinkMention[] = [];
  let section: string | null = null;
  for (const block of doc.content ?? []) {
    const cites = containsLink(block, targetId);
    if (block.type === 'heading') {
      if (cites) out.push({ text: blockText(block).trim().slice(0, SNIPPET_MAX), section: null });
      section = blockText(block).trim() || null;
      continue;
    }
    if (cites) out.push({ text: blockText(block).trim().slice(0, SNIPPET_MAX), section });
  }
  return out;
}

/** Text of EVERY top-level block that contains a wikilink/embed to `targetId`,
 *  in document order — one snippet per citing block. */
export function backlinkSnippets(doc: PMNode, targetId: string): string[] {
  return backlinkMentions(doc, targetId).map((m) => m.text);
}

/** Text of the top-level block that contains the first wikilink to `targetId`. */
export function backlinkSnippet(doc: PMNode, targetId: string): string {
  return backlinkSnippets(doc, targetId)[0] ?? '';
}

function containsLink(node: PMNode, targetId: string): boolean {
  if (node.type === 'wikilink' && node.attrs?.targetId === targetId) return true;
  if (node.type === 'objectEmbed' && node.attrs?.objectId === targetId) return true;
  return (node.content ?? []).some((c) => containsLink(c, targetId));
}

function inlineContent(content: BlockContent): PMNode[] {
  // A block's stored doc is {type:'doc', content:[{paragraph, content:[...inline]}]}.
  // Pull the inline content of its first paragraph (the editor only stored paragraphs).
  const firstPara = (content.doc.content ?? []).find((n) => n.type === 'paragraph');
  return firstPara?.content ?? [];
}

function leafNode(block: Block): PMNode | null {
  const c = block.content;
  switch (block.type) {
    case 'heading':
      return { type: 'heading', attrs: { level: c.attrs?.level ?? 1 }, content: inlineContent(c) };
    case 'quote':
      return { type: 'blockquote', content: [{ type: 'paragraph', content: inlineContent(c) }] };
    case 'code':
      return { type: 'codeBlock', attrs: { language: c.attrs?.language ?? null }, content: inlineContent(c) };
    case 'divider':
      return { type: 'horizontalRule' };
    case 'queryEmbed':
      return { type: 'queryEmbed', attrs: { queryId: c.attrs?.queryId ?? null } };
    case 'paragraph':
      return { type: 'paragraph', content: inlineContent(c) };
    default:
      return null; // list/todo handled in Task 5
  }
}

const LIST_TYPE: Record<string, string> = { bullet: 'bulletList', numbered: 'orderedList', todo: 'taskList' };

interface Tree { block: Block; children: Tree[]; }

function buildForest(blocks: Block[]): Tree[] {
  const byParent = new Map<string | null, Block[]>();
  for (const b of blocks) {
    const arr = byParent.get(b.parentBlockId) ?? [];
    arr.push(b);
    byParent.set(b.parentBlockId, arr);
  }
  for (const arr of byParent.values()) arr.sort((a, b) => a.position - b.position);
  const toTree = (b: Block): Tree => ({ block: b, children: (byParent.get(b.id) ?? []).map(toTree) });
  return (byParent.get(null) ?? []).map(toTree);
}

function listItemNode(t: Tree): PMNode {
  const c = t.block.content;
  const paraNode: PMNode = { type: 'paragraph', content: inlineContent(c) };
  const item: PMNode = t.block.type === 'todo'
    ? {
        type: 'taskItem',
        attrs: {
          id: newId(),
          checked: c.attrs?.checked === true,
          state: c.attrs?.checked === true ? 'done' : 'open',
        },
        content: [paraNode],
      }
    : { type: 'listItem', content: [paraNode] };
  const nested = nodesFromForest(t.children);
  if (nested.length) item.content = [...(item.content ?? []), ...nested];
  return item;
}

function nodesFromForest(forest: Tree[]): PMNode[] {
  const out: PMNode[] = [];
  let i = 0;
  while (i < forest.length) {
    const type = forest[i].block.type;
    const listType = LIST_TYPE[type];
    if (listType) {
      const items: PMNode[] = [];
      while (i < forest.length && forest[i].block.type === type) {
        items.push(listItemNode(forest[i]));
        i++;
      }
      out.push({ type: listType, content: items });
    } else {
      const node = leafNode(forest[i].block);
      if (node) out.push(node);
      i++;
    }
  }
  return out;
}

/**
 * Re-stamp taskItem ids that are missing or already in `seen` (Enter-split and
 * copy/paste clone the `id` attr — issue #70). `seen` accumulates across calls so
 * one set shared over every doc also catches cross-doc duplicates.
 * Returns the fixed doc, or null when nothing needed changing.
 */
export function dedupeTodoIds(doc: PMNode, seen: Set<string>): PMNode | null {
  let changed = false;
  const map = (node: PMNode): PMNode => {
    let next = node;
    if (node.type === 'taskItem') {
      const id = typeof node.attrs?.id === 'string' && node.attrs.id.length > 0 ? node.attrs.id : null;
      const finalId = id === null || seen.has(id) ? newId() : id;
      if (finalId !== id) {
        changed = true;
        next = { ...node, attrs: { ...node.attrs, id: finalId } };
      }
      seen.add(finalId);
    }
    if (node.content) {
      const content = node.content.map(map);
      if (content.some((c, i) => c !== node.content![i])) next = { ...next, content };
    }
    return next;
  };
  const result = map(doc);
  return changed ? result : null;
}

/** Return a new doc with the taskItem `taskId`'s state set and checked synced
 *  (`checked` is true only when state === 'done'); unchanged if not found. A repeating todo marked done on `today`
 *  gets its next occurrence (see applyRepeat). */
export function setTodoState(doc: PMNode, taskId: string, state: TaskState, today: string): PMNode {
  const checked = state === 'done';
  let prev: TaskState | null = null;
  const map = (node: PMNode): PMNode => {
    if (node.type === 'taskItem' && node.attrs?.id === taskId) {
      prev = asTaskState(node.attrs?.state, node.attrs?.checked);
      return { ...node, attrs: { ...node.attrs, state, checked } };
    }
    if (node.content) return { ...node, content: node.content.map(map) };
    return node;
  };
  const next = map(doc);
  return prev === null ? next : applyRepeat(next, taskId, prev, state, today);
}

/** To-do `taskId` due on `date` (null removes its date) and at `time` (undefined keeps its time); it keeps its repeat
 *  rule. Other to-dos are untouched. */
export function setTodoDue(doc: PMNode, taskId: string, date: string | null, time: string | null | undefined, today: string): PMNode {
  const map = (node: PMNode): PMNode => {
    if (node.type === 'taskItem' && node.attrs?.id === taskId) return withDue(node, date, time, date ? formatDueLabel(date, today) : '');
    return node.content ? { ...node, content: node.content.map(map) } : node;
  };
  return map(doc);
}

/** What a line says, and the notes it links to. */
interface Line { text: string; links: string[] }
const NO_LINE: Line = { text: '', links: [] };
const lineOf = (node: PMNode | undefined): Line => (node ? { text: blockText(node).trim(), links: extractLinkEdges(node) } : NO_LINE);
const joined = (a: Line, b: Line): Line => ({ text: [a.text, b.text].filter(Boolean).join('\n'), links: [...a.links, ...b.links] });

/** What can say what a to-do is about: the notes it links to, and what stands over it (its heading, a line ending in a
 *  colon right before its list, the to-do it is under). */
export interface TodoContext { links: string[]; over: Line }

export function todoContexts(doc: PMNode): Map<string, TodoContext> {
  const out = new Map<string, TodoContext>();
  const visit = (nodes: PMNode[], over: Line): void => {
    let heading = over;
    let intro = NO_LINE;
    for (const node of nodes) {
      const line = node.type === 'heading' || node.type === 'paragraph' ? lineOf(node) : NO_LINE;
      if (node.type === 'heading') heading = line;
      else if (node.type === 'taskItem') {
        const own = lineOf(node.content?.[0]);
        out.set(String(node.attrs?.id ?? ''), { links: own.links, over });
        visit((node.content ?? []).slice(1), joined(over, own));
      } else if (node.content) visit(node.content, joined(heading, intro));
      intro = line.text.endsWith(':') ? line : NO_LINE;
    }
  };
  visit(doc.content ?? [], NO_LINE);
  return out;
}

const changeTodo = (doc: PMNode, taskId: string, change: (line: PMNode) => PMNode): PMNode => {
  const map = (node: PMNode): PMNode => {
    if (node.type === 'taskItem' && node.attrs?.id === taskId && node.content?.[0]) return { ...node, content: [change(node.content[0]), ...node.content.slice(1)] };
    return node.content ? { ...node, content: node.content.map(map) } : node;
  };
  return map(doc);
};

/** Stands before the link that files a to-do, so it can be told from one the person typed: "Call [[Ada]]" is all theirs. */
export const FILED = ' · ';

/** To-do `taskId` with a link to a note at the end of its line. */
export const linkTodo = (doc: PMNode, taskId: string, targetId: string, label: string): PMNode =>
  changeTodo(doc, taskId, (line) => ({ ...line, content: [...(line.content ?? []), { type: 'text', text: FILED }, { type: 'wikilink', attrs: { targetId, label } }] }));

/** Takes back linkTodo: the link at the end of the line, if it is still there. */
export const unlinkTodo = (doc: PMNode, taskId: string, targetId: string): PMNode =>
  changeTodo(doc, taskId, (line) => {
    const content = line.content ?? [];
    const last = content.at(-1);
    if (last?.type !== 'wikilink' || last.attrs?.targetId !== targetId) return line;
    // The editor joins neighbouring text, so what stands before the link can be the end of a longer one.
    const before = content.at(-2);
    if (before?.type !== 'text' || !before.text?.endsWith(FILED)) return line;
    const text = before.text.slice(0, -FILED.length);
    return { ...line, content: [...content.slice(0, -2), ...(text ? [{ ...before, text }] : [])] };
  });

/**
 * Promote a taskItem (identified by `taskId`) out of its containing taskList,
 * replacing it with an `objectEmbed` block hoisted to the taskList's level in
 * the parent content array.
 *
 * Rules:
 * - lone item  → taskList is replaced by the embed
 * - first item → [embed, remaining-taskList]
 * - last item  → [remaining-taskList, embed]
 * - middle     → [before-taskList, embed, after-taskList]
 *
 * If the promoted taskItem contains a nested taskList (child todos), that
 * taskList is lifted as an additional node immediately after the embed
 * (children stay todos, not absorbed into the embed).
 *
 * Returns a new doc (immutable) or null when `taskId` is not found.
 */
export function promoteTodoToEmbed(doc: PMNode, taskId: string, objectId: string): PMNode | null {
  let found = false;

  const embedNode: PMNode = { type: 'objectEmbed', attrs: { objectId } };

  /**
   * Process a content array: if it contains a taskList that holds `taskId`,
   * splice the taskList out and insert the replacement nodes (embed + optional
   * lifted child taskList). Returns null if not found at this level, meaning
   * the caller should recurse deeper.
   */
  function processContent(content: PMNode[]): PMNode[] | null {
    for (let i = 0; i < content.length; i++) {
      const node = content[i];
      if (node.type === 'taskList') {
        const items = node.content ?? [];
        const idx = items.findIndex((item) => item.attrs?.id === taskId);
        if (idx !== -1) {
          found = true;
          const promotedItem = items[idx];
          // Collect any nested taskList from the promoted item's children
          const liftedChildren: PMNode[] = (promotedItem.content ?? []).filter(
            (c) => c.type === 'taskList',
          );
          // Nodes to splice in place of the taskList
          const replacement: PMNode[] = [];

          const before = items.slice(0, idx);
          const after = items.slice(idx + 1);

          if (before.length > 0) {
            replacement.push({ type: 'taskList', content: before });
          }
          replacement.push(embedNode);
          // Lifted child taskLists come right after the embed
          replacement.push(...liftedChildren);
          if (after.length > 0) {
            replacement.push({ type: 'taskList', content: after });
          }

          // Build new content array with replacement spliced in
          return [
            ...content.slice(0, i),
            ...replacement,
            ...content.slice(i + 1),
          ];
        }
      }
      // Recurse into this node's children
      if (node.content) {
        const newChildren = processContent(node.content);
        if (newChildren !== null) {
          // Rebuild content array with the updated node
          const updatedNode: PMNode = { ...node, content: newChildren };
          return [
            ...content.slice(0, i),
            updatedNode,
            ...content.slice(i + 1),
          ];
        }
      }
    }
    return null;
  }

  const newContent = processContent(doc.content ?? []);
  if (!found || newContent === null) return null;
  return { ...doc, content: newContent };
}

/** Fold a flat (already position-ordered) block list into one ProseMirror doc. */
export function blocksToDoc(blocks: Block[]): PMNode {
  if (blocks.length === 0) return emptyDoc();
  const content = nodesFromForest(buildForest(blocks));
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}
