import type { ReactNode } from 'react';
import {
  Pilcrow, Heading1, Heading2, Heading3, ListOrdered, ListChecks, ArrowUpRight, LayoutTemplate, ListChecks as ChecklistIcon, AtSign, Scale, Droplet, Mic, AudioLines,
  BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd, PanelTop, ListCollapse,
} from 'lucide-react';
import { List, Quote, Code, Minus, Search, Box, Heading, LayoutGrid, Globe, Image as ImageIcon, Table as TableIcon, Trash2, Info, Warning, Question } from '../icons/ui';
import { formatCombo, isMac } from '../keymap/keymap';
import type { ChainedCommands, Editor } from '@tiptap/core';
import type { Selection } from '@tiptap/pm/state';
import type { ObjectTemplate } from '../../types/domain';
import { instantiateTemplate, type TemplateVars } from './template';
import { toEditorDoc } from './unknownContent';
import { NEW_BLOCK } from './blocks/BlockNodes';
import { setCallout } from './Callout';
import { DICTATE_EVENT } from '../dictation/targets';

const ICON = 16;

/**
 * Walk the ProseMirror selection's ancestor nodes from the innermost outward.
 * Returns the `id` attr of the nearest enclosing `taskItem` node, or null when
 * the caret is not inside a taskItem.
 *
 * Exported as a pure function for testability.
 */
export function findEnclosingTaskItemId(selection: Selection): string | null {
  const { $from } = selection;
  for (let depth = $from.depth; depth >= 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === 'taskItem') {
      const id = node.attrs?.id;
      return typeof id === 'string' && id.length > 0 ? id : null;
    }
  }
  return null;
}

export interface SlashItem {
  /** Stable identifier (used by tests and the menu key). */
  key: string;
  label: string;
  icon: ReactNode;
  /** Apply this block kind at the current caret. */
  run: (editor: Editor) => void;
  /** A native block kind's command as a chain step — Turn into chains it after its own steps. */
  apply?: (chain: ChainedCommands) => ChainedCommands;
  /** Extra search terms (markdown shortcuts, synonyms). */
  aliases?: string[];
  /** Right-aligned shortcut hint, e.g. the markdown that produces the block. */
  hint?: string;
  /** Parent group label — set on search results so "Workday" reads "Template". */
  crumb?: string;
}

/** A top-level row that opens a submenu instead of running. */
export interface SlashGroup {
  key: string;
  label: string;
  icon: ReactNode;
  children: SlashItem[];
}

export type SlashEntry = SlashItem | SlashGroup;

export const isSlashGroup = (e: SlashEntry): e is SlashGroup => 'children' in e;

/** What the menu depends on besides the query: the doc type's templates,
 *  whether the caret sits in a to-do (for "Promote to object") and in a table (no table in a table). */
export interface SlashContext {
  templates: SlashItem[];
  inTodo: boolean;
  inTable?: boolean;
}

const insertBlock = (kind: keyof typeof NEW_BLOCK) => (editor: Editor) =>
  editor.chain().focus().insertContent(NEW_BLOCK[kind]()).run();

/** Named card blocks (lib/editor/blocks). */
export const BLOCK_SLASH_ITEMS: SlashItem[] = [
  { key: 'block:checklist', label: 'Checklist', aliases: ['check', 'progress'], icon: <ChecklistIcon size={ICON} />, run: insertBlock('checklist') },
  { key: 'block:decision', label: 'Decision', aliases: ['pros', 'cons', 'options'], icon: <Scale size={ICON} />, run: insertBlock('decision') },
  { key: 'block:link', label: 'Link preview', aliases: ['url', 'bookmark', 'web'], icon: <Globe size={ICON} />, run: insertBlock('linkPreview') },
  { key: 'block:tracker', label: 'Tracker', aliases: ['count', 'goal', 'habit'], icon: <Droplet size={ICON} />, run: insertBlock('tracker') },
];

const item = (key: string, label: string, icon: ReactNode, run: SlashItem['run'], hint?: string, aliases: string[] = []): SlashItem =>
  ({ key, label, icon: icon, run, hint, aliases: hint ? [...aliases, hint] : aliases });

const kind = (key: string, label: string, icon: ReactNode, apply: NonNullable<SlashItem['apply']>, hint?: string, aliases: string[] = []): SlashItem =>
  ({ ...item(key, label, icon, (e) => apply(e.chain().focus()).run(), hint, aliases), apply });

/** Native block kinds. Each `run` applies a TipTap chain command at the caret;
 *  the Suggestion plugin deletes the typed `/query` first. */
export const SLASH_ITEMS: SlashItem[] = [
  kind('paragraph', 'Text', <Pilcrow size={ICON} />, (c) => c.setParagraph(), undefined, ['paragraph', 'plain']),
  kind('heading1', 'Heading 1', <Heading1 size={ICON} />, (c) => c.setHeading({ level: 1 }), '#', ['h1', 'title']),
  kind('heading2', 'Heading 2', <Heading2 size={ICON} />, (c) => c.setHeading({ level: 2 }), '##', ['h2', 'subtitle']),
  kind('heading3', 'Heading 3', <Heading3 size={ICON} />, (c) => c.setHeading({ level: 3 }), '###', ['h3']),
  kind('bulletList', 'Bulleted list', <List size={ICON} />, (c) => c.toggleBulletList(), '-', ['ul', 'bullet']),
  kind('orderedList', 'Numbered list', <ListOrdered size={ICON} />, (c) => c.toggleOrderedList(), '1.', ['ol', 'number']),
  kind('taskList', 'To-do', <ListChecks size={ICON} />, (c) => c.toggleTaskList(), '[ ]', ['todo', 'task', 'checkbox', '[]']),
  kind('blockquote', 'Quote', <Quote size={ICON} />, (c) => c.setBlockquote(), '>', ['blockquote', 'citation']),
  kind('callout', 'Callout', <Info size={ICON} />, (c) => c.command(setCallout('note')), undefined, ['note', 'info', 'tip', 'aside', 'box', 'highlight']),
  kind('callout:attention', 'Attention', <Warning size={ICON} />, (c) => c.command(setCallout('attention')), undefined, ['callout', 'warning', 'important', 'caution', 'alert']),
  kind('callout:confirm', 'To confirm', <Question size={ICON} />, (c) => c.command(setCallout('confirm')), undefined, ['callout', 'question', 'unsure', 'check', 'open']),
  // No typed shortcut: `>` is the quote, as in Markdown. The line (or lines) at the caret become the toggle's.
  kind('toggle', 'Toggle', <ListCollapse size={ICON} />, (c) => c.wrapIn('toggle'), undefined, ['details', 'collapse', 'expand', 'fold', 'accordion', 'spoiler']),
  kind('codeBlock', 'Code', <Code size={ICON} />, (c) => c.setCodeBlock(), '```', ['snippet']),
  item('horizontalRule', 'Divider', <Minus size={ICON} />, (e) => e.chain().focus().setHorizontalRule().run(), '---', ['hr', 'line', 'separator']),
  item('objectEmbed', 'Embed object', <Box size={ICON} />,
    (e) => e.chain().focus().insertContent({ type: 'objectEmbed', attrs: { objectId: null } }).run(), undefined, ['embed', 'card']),
  item('queryEmbed', 'Collection view', <Search size={ICON} />,
    (e) => e.chain().focus().insertContent({ type: 'queryEmbed', attrs: { queryId: null } }).run(), undefined, ['query', 'collection', 'view', 'list']),
];

/** A 3 × 3 table with a header row, the caret in its first cell. */
const TABLE: SlashItem = item('table', 'Table', <TableIcon size={ICON} />,
  (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), undefined, ['grid', 'spreadsheet', 'columns', 'rows', '|']);

const combo = (keys: string) => formatCombo(keys, isMac());

/** What can be done to the table at the caret: offered in the slash menu there and in the table's bar. */
export const TABLE_SLASH_ITEMS: SlashItem[] = [
  kind('table:rowAbove', 'Row above', <BetweenHorizontalStart size={ICON} />, (c) => c.addRowBefore(), combo('Mod+Alt+ArrowUp'), ['add row', 'insert row']),
  kind('table:rowBelow', 'Row below', <BetweenHorizontalEnd size={ICON} />, (c) => c.addRowAfter(), combo('Mod+Alt+ArrowDown'), ['add row', 'insert row']),
  kind('table:colLeft', 'Column left', <BetweenVerticalStart size={ICON} />, (c) => c.addColumnBefore(), combo('Mod+Alt+ArrowLeft'), ['add column', 'insert column']),
  kind('table:colRight', 'Column right', <BetweenVerticalEnd size={ICON} />, (c) => c.addColumnAfter(), combo('Mod+Alt+ArrowRight'), ['add column', 'insert column']),
  kind('table:header', 'Header row', <PanelTop size={ICON} />, (c) => c.toggleHeaderRow(), undefined, ['heading row', 'title row']),
  kind('table:deleteRow', 'Delete row', <Trash2 size={ICON} />, (c) => c.deleteRow(), undefined, ['remove row']),
  kind('table:deleteColumn', 'Delete column', <Trash2 size={ICON} />, (c) => c.deleteColumn(), undefined, ['remove column']),
  kind('table:delete', 'Delete table', <Trash2 size={ICON} />, (c) => c.deleteTable(), undefined, ['remove table']),
];

/** Media blocks: the view picks / records the file after insertion. */
export const MEDIA_SLASH_ITEMS: SlashItem[] = [
  item('image', 'Image', <ImageIcon size={ICON} />, (e) => e.chain().focus().insertContent({ type: 'image' }).run(), undefined, ['photo', 'picture', 'screenshot', 'img']),
  item('audioNote', 'Audio note', <Mic size={ICON} />, (e) => e.chain().focus().insertContent({ type: 'audioNote' }).run(), undefined, ['voice', 'record', 'memo', 'sound']),
];

const byKey = (key: string) => SLASH_ITEMS.find((i) => i.key === key)!;

/** Opens the `[[` object picker at the caret (WikiLinkSuggestion takes over). */
const LINK_OBJECT: SlashItem = item('linkObject', 'Link object', <AtSign size={ICON} />,
  (e) => e.chain().focus().insertContent('[[').run(), '[[', ['wikilink', 'mention', 'reference', '@']);

/** Starts dictation at the caret, hands-free (Dictation listens for the event at the window).
 *  Found by typing (/dictate, /voice): the top level keeps its six rows. */
const DICTATE: SlashItem = item('dictate', 'Dictate', <AudioLines size={ICON} />,
  (e) => { e.view.dom.dispatchEvent(new CustomEvent(DICTATE_EVENT, { bubbles: true })); }, undefined, ['voice', 'speak', 'talk', 'dictation', 'speech']);

/** The callout's other two kinds, found by typing: Block has one row for all three, and the callout's icon changes them. */
const CALLOUT_KINDS_TYPED = ['callout:attention', 'callout:confirm'].map(byKey);

/** Contextual: only offered while the caret is inside a to-do. Emits a
 *  CustomEvent that bubbles to ObjectView/DayView, which host the TypePicker. */
const PROMOTE_TODO: SlashItem = item('promoteTodo', 'Promote to object', <ArrowUpRight size={ICON} />, (editor) => {
  const taskId = findEnclosingTaskItemId(editor.state.selection);
  if (!taskId) return;
  editor.view.dom.dispatchEvent(new CustomEvent('annoto:promote-todo', { detail: { taskId }, bubbles: true }));
}, undefined, ['task', 'convert']);

/** One item per template of the doc's type — inserts a fresh copy (new todo ids), its
 *  variables filled from `varsFor` (read as it runs, so {{time}} is the insert's). What a newer
 *  Annoto wrote in the template goes in as placeholders, as when a note opens (unknownContent.ts). */
export function templateSlashItems(templates: ObjectTemplate[], varsFor?: () => TemplateVars): SlashItem[] {
  return templates.map((t) => ({
    key: `template:${t.id}`,
    label: t.name,
    icon: <LayoutTemplate size={ICON} />,
    aliases: ['template'],
    run: (editor) => {
      editor.chain().focus().insertContent(toEditorDoc(instantiateTemplate(t.doc, varsFor?.())).content ?? []).run();
    },
  }));
}

/** The menu before anything is typed: six short rows, three of them submenus
 *  (bencho "Create menu" density). Empty groups are dropped. */
export function slashMenu(ctx: SlashContext): SlashEntry[] {
  const entries: SlashEntry[] = [
    byKey('paragraph'),
    { key: 'group:heading', label: 'Heading', icon: <Heading size={ICON} />, children: ['heading1', 'heading2', 'heading3'].map(byKey) },
    { key: 'group:list', label: 'List', icon: <List size={ICON} />, children: ['bulletList', 'orderedList', 'taskList'].map(byKey) },
    { key: 'group:block', label: 'Block', icon: <LayoutGrid size={ICON} />,
      children: [...MEDIA_SLASH_ITEMS, ...(ctx.inTable ? [] : [TABLE]), ...BLOCK_SLASH_ITEMS, ...['callout', 'toggle', 'blockquote', 'codeBlock', 'horizontalRule', 'objectEmbed', 'queryEmbed'].map(byKey)] },
    LINK_OBJECT,
    { key: 'group:template', label: 'Template', icon: <LayoutTemplate size={ICON} />, children: ctx.templates },
    ...(ctx.inTodo ? [PROMOTE_TODO] : []),
    ...(ctx.inTable ? [{ key: 'group:table', label: 'Table', icon: <TableIcon size={ICON} />, children: TABLE_SLASH_ITEMS }] : []),
  ];
  return entries.filter((e) => !isSlashGroup(e) || e.children.length > 0);
}

/** Typed query → every leaf (group children carry their group as `crumb`),
 *  matched on label or alias; label prefixes rank first. */
export function searchSlash(query: string, ctx: SlashContext): SlashItem[] {
  const q = query.trim().toLowerCase();
  const leaves = [...slashMenu(ctx).flatMap((e) => (isSlashGroup(e) ? e.children.map((c) => ({ ...c, crumb: e.label })) : [e])), ...CALLOUT_KINDS_TYPED, DICTATE];
  const score = (i: SlashItem): number => {
    const label = i.label.toLowerCase();
    if (label.startsWith(q)) return 0;
    if ((i.aliases ?? []).some((a) => a.toLowerCase() === q)) return 0;
    if (label.includes(q)) return 1;
    if ((i.aliases ?? []).some((a) => a.toLowerCase().startsWith(q))) return 2;
    return -1;
  };
  return leaves
    .map((i) => ({ i, s: score(i) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s)
    .map((x) => x.i);
}
