import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { ReactRenderer } from '@tiptap/react';
import { todayIso } from '../../lib/date/day';
import { caretAfterPill, setPillDate, suggestionItems, type DateItem } from './DateSuggestion';
import { DatePillPicker, type DatePillPickerProps } from './DatePillPicker';
import { positionMenu } from './suggestionMenu';

export const datePillClickKey = new PluginKey('datePillClick');

let closeOpenMenu: (() => void) | null = null;

/** Open the picker under the date pill at `pos`. One at a time; a change to the note closes it (`pos` would drift). */
export function openDatePillMenu(editor: Editor, pos: number, anchor: HTMLElement): void {
  closeOpenMenu?.();
  const menu = document.createElement('div');
  menu.className = 'doc-suggestion-floating doc-suggestion-floating--click'; // opened with a click: it enters (app.css)

  const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }): void => {
    if (transaction.docChanged) close();
  };
  const close = (): void => {
    if (closeOpenMenu !== close) return;
    closeOpenMenu = null;
    editor.off('transaction', onTransaction);
    editor.off('destroy', close);
    renderer.destroy();
    menu.remove();
  };
  const renderer = new ReactRenderer(DatePillPicker, {
    editor,
    props: {
      items: (query: string) => suggestionItems(query, editor.state, todayIso(), pos),
      onPick: (item: DateItem) => {
        close();
        setPillDate(editor, pos, item);
      },
      onCancel: () => {
        close();
        caretAfterPill(editor, pos);
      },
      onClose: close,
      onResults: () => positionMenu(menu, () => anchor.getBoundingClientRect()),
    } satisfies DatePillPickerProps,
  });

  closeOpenMenu = close;
  editor.on('transaction', onTransaction);
  editor.on('destroy', close);
  menu.appendChild(renderer.element);
  document.body.appendChild(menu);
  // React rendered the field before it was in the page, where autoFocus can't take: focus it now it is.
  menu.querySelector('input')?.focus();
  positionMenu(menu, () => anchor.getBoundingClientRect());
}

/** Clicking a date pill in an editable note opens the date and repeat menu `!` opens (mouse editing of #58). */
export const DatePillClick = Extension.create({
  name: 'datePillClick',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: datePillClickKey,
        props: {
          handleClickOn: (view, _pos, node, nodePos) => {
            if (node.type.name !== 'dueDate' || !view.editable) return false;
            const dom = view.nodeDOM(nodePos);
            if (!(dom instanceof HTMLElement)) return false;
            openDatePillMenu(editor, nodePos, dom);
            return true;
          },
        },
      }),
    ];
  },
});
