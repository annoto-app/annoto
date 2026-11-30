import TaskItem from '@tiptap/extension-task-item';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { newId } from '../db/ids';
import { asTaskState, nextTaskState } from '../tasks/types';

const stampKey = new PluginKey('taskItemIdStamp');

/**
 * `TaskItem` extended with:
 * - a stable `id` attribute (`data-id`) for doc-addressable todos.
 * - a `state` attribute (`data-state`) carrying the three-state TaskState.
 *
 * The `appendTransaction` plugin stamps missing `id`s and normalises missing
 * `state` values in the same pass. A custom NodeView wires the checkbox input
 * so each click CYCLES open → doing → done → open instead of toggling.
 */
export const TaskItemWithId = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-id'),
        renderHTML: (attrs) => (attrs.id ? { 'data-id': attrs.id as string } : {}),
      },
      state: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-state'),
        renderHTML: (attrs) =>
          attrs.state ? { 'data-state': attrs.state as string } : {},
      },
    };
  },

  addProseMirrorPlugins() {
    const parent = this.parent?.() ?? [];
    const itemName = this.name;
    return [
      ...parent,
      new Plugin({
        key: stampKey,
        appendTransaction: (_transactions, _oldState, newState) => {
          let tr = newState.tr;
          let modified = false;
          // Enter-split and paste clone attrs — id included — so a duplicate id is
          // as broken as a missing one (issue #70). Track ids seen in this walk and
          // re-stamp repeats. First occurrence keeps the id, so an existing todo
          // never changes identity under a task index that resolves by id.
          const seen = new Set<string>();
          newState.doc.descendants((node, pos) => {
            if (node.type.name === itemName) {
              const needsId = !node.attrs.id || seen.has(node.attrs.id as string);
              const needsState = node.attrs.state == null;
              const id = needsId ? newId() : (node.attrs.id as string);
              seen.add(id);
              if (needsId || needsState) {
                tr = tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  ...(needsId ? { id } : {}),
                  ...(needsState
                    ? { state: asTaskState(null, node.attrs.checked) }
                    : {}),
                });
                modified = true;
              }
            }
          });
          // Mark so DocEditor's onUpdate can tell normalization from real edits
          // (a bare open of a legacy doc must not schedule a save).
          return modified ? tr.setMeta('annotoNormalize', true) : null;
        },
      }),
    ];
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      // Build the same DOM structure TipTap's default TaskItem uses:
      // li[data-type="taskItem"] > label[contenteditable=false] > input[checkbox]
      //                          > div (contentDOM)
      const li = document.createElement('li');
      li.dataset.type = 'taskItem';

      const label = document.createElement('label');
      label.contentEditable = 'false';

      const input = document.createElement('input');
      input.type = 'checkbox';

      const content = document.createElement('div');

      label.appendChild(input);
      li.appendChild(label);
      li.appendChild(content);

      // Sync visual state from a node's attrs.
      const sync = (n: typeof node) => {
        const s = asTaskState(n.attrs.state, n.attrs.checked);
        li.dataset.checked = String(s === 'done');
        li.dataset.state = s;
        input.checked = s === 'done';
        input.indeterminate = s === 'doing';
      };

      sync(node);

      // Each toggle cycles open → doing → done → open. Listen on `change`, not
      // `click` + preventDefault: cancelling a checkbox click makes the browser
      // restore checked/indeterminate AFTER the handler returns, clobbering the
      // values sync() just wrote (struck text with an unchecked box). On change
      // the native toggle has already committed, so sync()'s writes stick.
      input.addEventListener('change', () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos == null) return;
        const target = editor.state.doc.nodeAt(pos);
        if (!target) return;
        const current = asTaskState(target.attrs.state, target.attrs.checked);
        const next = nextTaskState(current);
        editor
          .chain()
          .command(({ tr }) => {
            tr.setNodeMarkup(pos, undefined, {
              ...target.attrs,
              state: next,
              checked: next === 'done',
            });
            return true;
          })
          .run();
      });

      return {
        dom: li,
        contentDOM: content,
        update: (updated) => {
          if (updated.type.name !== 'taskItem') return false;
          sync(updated);
          return true;
        },
      };
    };
  },
});
