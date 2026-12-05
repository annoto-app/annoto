import { Node, mergeAttributes } from '@tiptap/core';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

// A toggle: its first line is always shown, the lines under it only while it is open. The block and its lines are the
// note's content; whether it is open is this device's (folding.ts), so a toggle starts closed on every device.
// ponytail: the first line is the toggle's first paragraph, not a node of its own, so Enter, Backspace and joins work
// as in any list item; a separate summary node is needed only if the first line ever has to be a heading.

export const TOGGLE = 'toggle';

type Dispatch = ((tr: Transaction) => void) | undefined;

/** Another app's `<details>`: its `<summary>` becomes the first line. */
function detailsContent(el: HTMLElement): HTMLElement {
  const box = document.createElement('div');
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeName !== 'SUMMARY') {
      box.append(child.cloneNode(true));
      continue;
    }
    const line = document.createElement('p');
    line.append(...Array.from(child.childNodes, (n) => n.cloneNode(true)));
    box.append(line);
  }
  return box;
}

/** Backspace at the start of a toggle's first line: the toggle goes, its lines stay as they are. */
function unwrap(state: EditorState, dispatch: Dispatch): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.depth < 2 || $from.parentOffset !== 0 || $from.index(-1) !== 0) return false;
  const toggle = $from.node(-1);
  if (toggle.type.name !== TOGGLE) return false;
  if (dispatch) {
    const pos = $from.before(-1);
    const tr = state.tr.replaceWith(pos, pos + toggle.nodeSize, toggle.content);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
  }
  return true;
}

/** True on an empty line inside a toggle that is neither its first nor its last. */
function onEmptyMiddleLine(state: EditorState): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.depth < 2 || $from.parent.content.size > 0 || $from.parent.type.name !== 'paragraph') return false;
  const index = $from.index(-1);
  return $from.node(-1).type.name === TOGGLE && index > 0 && index < $from.node(-1).childCount - 1;
}

export const ToggleNode = Node.create({
  name: TOGGLE,
  group: 'block',
  content: 'paragraph block*',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-toggle]' }, { tag: 'details', contentElement: detailsContent }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-toggle': '' }), 0],
  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => unwrap(editor.state, editor.view.dispatch),
      // An empty last line leaves the toggle, as in a list (the editor's own Enter lifts it out). An empty line in the
      // middle is a new line: the editor would split the toggle in two there.
      Enter: ({ editor }) => onEmptyMiddleLine(editor.state) && editor.commands.splitBlock(),
    };
  },
});
