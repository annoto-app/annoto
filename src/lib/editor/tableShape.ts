import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// What a table's own words say about how to draw it: a short value stays on one line, amounts line up on the right,
// a first column of times makes a timetable, and in a narrow place each row becomes an entry (styles/blocks.css).
// Only classes and data attributes on the screen: nothing of it is written in the note or synced.

/** Up to this many characters the name of a row, or a value in figures, keeps to one line. */
const SHORT_MAX = 18;
/** A word longer than this (a web address) breaks, or it would widen the whole table. */
const LONG_WORD_MIN = 28;
/** Fewer columns than this fit side by side even on a phone. */
const STACK_MIN_COLUMNS = 3;
/** From this many columns the words get a step smaller, to stay side by side in the page's width. */
const DENSE_MIN_COLUMNS = 5;
/** One amount alone does not make a column of them. */
const AMOUNTS_MIN = 2;

const TIME = /^\d{1,2}:\d{2}(\s?[–-]\s?\d{1,2}:\d{2})?(\s?[ap]m)?$/i;
/** "10", "1,215.95 €", "$20", "75%", "15 EUR". Not "+39 000…": a phone number has no sum. */
const AMOUNT = /^[-−]?[€$£¥]?\s?(\d{1,3}([.,\s'’]\d{3})+|\d+)([.,]\d+)?\s?(%|[€$£¥]|[A-Z]{3})?$/;

/** A phone number, a time, "18:30–23:30", "9–12 °C": broken over two lines it is hard to read. */
const FIGURES = /^[+−-]?[€$£¥]?[\d\s.,:/()–-]*\d[\d\s.,:/()–-]*(%|[€$£¥]|°?\p{L}{1,3})?$/u;

interface CellShape {
  /** Where the cell starts, from the table's own start. */
  offset: number;
  size: number;
  className: string;
  /** The name of its column, for a body cell under a header row. */
  label: string;
}

export interface TableShape {
  /** The first column is times: most of its rows, a few may be in words ("Afternoon"). */
  byTime: boolean;
  /** In a narrow place each row reads as an entry, its cells under one another: every column but the first has a name to show. */
  stacks: boolean;
  /** Many columns: smaller words. */
  dense: boolean;
  cells: readonly CellShape[];
}

/** A cell's words; a mention counts for its name, any other inline object for a space. */
const wordsOf = (cell: PMNode): string => cell.textBetween(0, cell.content.size, ' ', (leaf) => String(leaf.attrs.label ?? ' ')).trim();

const isTimes = (texts: readonly string[]): boolean => {
  const filled = texts.filter(Boolean);
  return filled.length > 0 && filled.every((t) => t.length <= SHORT_MAX) && filled.filter((t) => TIME.test(t)).length * 2 > filled.length;
};

const isAmounts = (texts: readonly string[]): boolean => {
  const filled = texts.filter(Boolean);
  return filled.length >= AMOUNTS_MIN && filled.every((t) => AMOUNT.test(t));
};

function classesOf(cell: PMNode, text: string, column: number, amounts: boolean): string {
  const fitsOneLine = text.length > 0 && text.length <= SHORT_MAX && cell.childCount === 1;
  const names = [
    // A width someone gave the column wins: there it may wrap.
    fitsOneLine && (column === 0 || FIGURES.test(text)) && !cell.attrs.colwidth && 'is-short',
    text.split(/\s+/).some((word) => word.length >= LONG_WORD_MIN) && 'is-long-word',
    amounts && !cell.attrs.align && 'is-amount',
  ];
  return names.filter(Boolean).join(' ');
}

function readShape(table: PMNode): TableShape {
  const map = TableMap.get(table);
  const headerRow = table.firstChild!;
  let hasHeader = true;
  headerRow.forEach((cell) => { hasHeader &&= cell.type.name === 'tableHeader'; });

  // A merged cell is under more than one name: it is read once, at its first place.
  const seen = new Set<number>();
  const read = map.map.flatMap((offset, i) => {
    if (seen.has(offset)) return [];
    seen.add(offset);
    const node = table.nodeAt(offset)!;
    return [{ offset, node, text: wordsOf(node), column: i % map.width, isHead: hasHeader && i < map.width }];
  });
  const isMerged = read.length !== map.map.length;
  const bodyOf = (column: number) => read.filter((c) => c.column === column && !c.isHead).map((c) => c.text);
  const columns = Array.from({ length: map.width }, (_, column) => ({
    amounts: !isMerged && isAmounts(bodyOf(column)),
    name: hasHeader && !isMerged ? read[column].text : '',
  }));

  return {
    byTime: isTimes(bodyOf(0)),
    stacks: !isMerged && map.height > 1 && map.width >= STACK_MIN_COLUMNS && columns.slice(1).every((c) => c.name),
    dense: map.width >= DENSE_MIN_COLUMNS,
    cells: read.map(({ offset, node, text, column, isHead }) => ({
      offset,
      size: node.nodeSize,
      className: classesOf(node, text, column, columns[column].amounts),
      label: isHead ? '' : columns[column].name,
    })),
  };
}

/** Nodes never change, so a table is read again only when it was edited. */
const shapes = new WeakMap<PMNode, TableShape>();

export function tableShape(table: PMNode): TableShape {
  const known = shapes.get(table);
  if (known) return known;
  const shape = readShape(table);
  shapes.set(table, shape);
  return shape;
}

function drawn(table: PMNode, pos: number): Decoration[] {
  const { byTime, stacks, dense, cells } = tableShape(table);
  const marks = { ...(byTime && { 'data-by-time': '' }), ...(stacks && { 'data-stacks': '' }), ...(dense && { 'data-dense': '' }) };
  return [
    Decoration.node(pos, pos + table.nodeSize, marks),
    ...cells.flatMap(({ offset, size, className, label }) => {
      if (!className && !label) return [];
      const from = pos + 1 + offset;
      return [Decoration.node(from, from + size, { ...(className && { class: className }), ...(label && { 'data-label': label }) })];
    }),
  ];
}

function allDrawn(doc: PMNode): DecorationSet {
  const all: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'table') all.push(...drawn(node, pos));
    return !node.isTextblock;
  });
  return all.length ? DecorationSet.create(doc, all) : DecorationSet.empty;
}

/**
 * The table around the caret: its column lines show, to see the cells while writing in them. With the caret in its
 * first row it stays a grid everywhere: as entries that row is hidden, and a new table starts with naming its columns.
 */
function withActive(state: EditorState, set: DecorationSet): DecorationSet {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name !== 'table') continue;
    const className = $from.index(depth) === 0 ? 'is-active is-naming' : 'is-active';
    return set.add(state.doc, [Decoration.node($from.before(depth), $from.after(depth), { class: className })]);
  }
  return set;
}

const shapeKey = new PluginKey<DecorationSet>('tableShape');

export const TableShapes = Extension.create({
  name: 'tableShapes',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: shapeKey,
        state: {
          init: (_config, state) => allDrawn(state.doc),
          apply: (tr, set) => (tr.docChanged ? allDrawn(tr.doc) : set),
        },
        props: { decorations: (state) => withActive(state, shapeKey.getState(state) ?? DecorationSet.empty) },
      }),
    ];
  },
});
