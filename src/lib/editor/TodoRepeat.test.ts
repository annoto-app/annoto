// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { extractTodos } from './doc';
import { pillAttrs, successorTaskId } from './repeatTodo';
import type { ProseMirrorJSON } from '../../types/domain';

const MONDAYS = { freq: 'weekly', interval: 1, days: [1] } as const;

function makeEditor(): Editor {
  return new Editor({
    extensions: richDocExtensions(''),
    content: {
      type: 'doc',
      content: [{
        type: 'taskList',
        content: [{
          type: 'taskItem',
          attrs: { id: 'a', state: 'open', checked: false },
          content: [{ type: 'paragraph', content: [
            { type: 'text', text: 'Water the plants ' },
            { type: 'dueDate', attrs: pillAttrs('2026-12-07', '', MONDAYS) },
          ] }],
        }],
      }],
    },
  });
}

/** What the checkbox does: put the to-do with id `id` into `state`. */
function setState(editor: Editor, id: string, state: 'open' | 'doing' | 'done'): void {
  let at = -1;
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name === 'taskItem' && n.attrs.id === id) at = pos;
  });
  const node = editor.state.doc.nodeAt(at)!;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, state, checked: state === 'done' }));
}

const todos = (editor: Editor) =>
  extractTodos(editor.getJSON() as ProseMirrorJSON).map((t) => [t.taskId, t.state, t.date, t.repeat]);

describe('TodoRepeat in the editor', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 5, 12)); // Saturday, Dec 5 2026, local
  });
  afterEach(() => vi.useRealTimers());

  it('ticking done adds the next occurrence and moves the rule to it', () => {
    const editor = makeEditor();
    setState(editor, 'a', 'done');
    expect(todos(editor)).toEqual([
      ['a', 'done', '2026-12-07', null],
      [successorTaskId('a'), 'open', '2026-12-14', 'FREQ=WEEKLY;BYDAY=MO'],
    ]);
    editor.destroy();
  });

  it('one undo takes back both the tick and the next occurrence', () => {
    const editor = makeEditor();
    setState(editor, 'a', 'done');
    editor.commands.undo();
    expect(todos(editor)).toEqual([['a', 'open', '2026-12-07', 'FREQ=WEEKLY;BYDAY=MO']]);
    editor.commands.redo();
    expect(todos(editor)).toHaveLength(2);
    editor.destroy();
  });

  it('cycling back to open takes the untouched next occurrence away', () => {
    const editor = makeEditor();
    setState(editor, 'a', 'done');
    setState(editor, 'a', 'open');
    expect(todos(editor)).toEqual([['a', 'open', '2026-12-07', 'FREQ=WEEKLY;BYDAY=MO']]);
    setState(editor, 'a', 'doing');
    setState(editor, 'a', 'done');
    expect(todos(editor)).toHaveLength(2);
    editor.destroy();
  });

  it('a doc that arrives already done (another device, the tasks list) is left as it is', () => {
    const editor = makeEditor();
    const done = makeEditor();
    setState(done, 'a', 'done');
    editor.commands.setContent(done.getJSON());
    expect(todos(editor)).toEqual(todos(done));
    editor.destroy();
    done.destroy();
  });
});
