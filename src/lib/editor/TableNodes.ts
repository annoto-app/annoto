import { Extension } from '@tiptap/core';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import type { Node as PMNode, NodeType, Schema } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { TableShapes } from './tableShape';

/** Narrowest a column gets, when made or dragged (px). */
const CELL_MIN_WIDTH = 48;

/**
 * The cells of a typed Markdown table row (`| Name | Role |`), or null when the line is not one.
 * Two columns at least, so a lone `| note |` stays text. `\|` is a pipe inside a cell.
 */
export function pipeCells(line: string): string[] | null {
  const text = line.trim();
  if (!/^\|.*[^\\]\|$/.test(text)) return null;
  const cells = text.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  return cells.length >= 2 ? cells : null;
}

function headedTable(schema: Schema, header: string[]): PMNode {
  const { table, tableRow, tableHeader, tableCell, paragraph } = schema.nodes;
  const cell = (type: NodeType, text: string) => type.create(null, paragraph.create(null, text ? schema.text(text) : null));
  return table.create(null, [
    tableRow.create(null, header.map((t) => cell(tableHeader, t))),
    tableRow.create(null, header.map(() => cell(tableCell, ''))),
  ]);
}

/**
 * Keys for tables. ↵ at the end of a top-level `| a | b |` line makes it a table's header row.
 * ⌘⌥ and an arrow adds a row or column on that side (as in other notes apps). ⌫ on whole rows or
 * columns deletes them; on some cells it only clears them (prosemirror-tables). Tab / ⇧Tab and
 * deleting a fully selected table come with the Table extension.
 * Above the default priority: the table plugin would clear a selected row before this deletes it.
 */
const TableKeys = Extension.create({
  name: 'tableKeys',
  priority: 110,
  addKeyboardShortcuts() {
    const deleteLines = () => {
      const { selection } = this.editor.state;
      if (!(selection instanceof CellSelection)) return false;
      const rows = selection.isRowSelection();
      const cols = selection.isColSelection();
      if (rows && cols) return false; // the whole table: the Table extension deletes it
      if (rows) return this.editor.commands.deleteRow();
      if (cols) return this.editor.commands.deleteColumn();
      return false;
    };
    return {
      Enter: ({ editor }) => {
        const { state, view } = editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== $from.parent.content.size) return false;
        const cells = pipeCells($from.parent.textContent);
        if (!cells) return false;
        const start = $from.before(1);
        const node = headedTable(state.schema, cells);
        const tr = state.tr.replaceWith(start, $from.after(1), node);
        // Into the table, past the header row, into the body row, its first cell and paragraph.
        const firstBodyCell = start + 1 + node.child(0).nodeSize + 3;
        view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(firstBodyCell))).scrollIntoView());
        return true;
      },
      'Mod-Alt-ArrowUp': () => this.editor.commands.addRowBefore(),
      'Mod-Alt-ArrowDown': () => this.editor.commands.addRowAfter(),
      'Mod-Alt-ArrowLeft': () => this.editor.commands.addColumnBefore(),
      'Mod-Alt-ArrowRight': () => this.editor.commands.addColumnAfter(),
      Backspace: deleteLines,
      Delete: deleteLines,
    };
  },
});

/** Tables for the note editor: a header row, resizable columns, Tab between cells. */
export const TABLE_NODES = [
  // Node selection kept: Esc selects the whole table as a block (block bar, ⌫, ⌥↑↓, ⌘D) instead of all its cells.
  Table.configure({ resizable: true, cellMinWidth: CELL_MIN_WIDTH, allowTableNodeSelection: true }),
  TableRow,
  // Cells take any block (TipTap's default): a list in a pasted table's cell stays a list instead of breaking the table.
  TableHeader,
  TableCell,
  TableKeys,
  TableShapes,
];
