// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import TaskList from '@tiptap/extension-task-list';
import { TaskItemWithId } from './TaskItemId';

function makeEditor() {
  return new Editor({
    extensions: [Document, Paragraph, Text, TaskList, TaskItemWithId.configure({ nested: true })],
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
  });
}

describe('TaskItemWithId', () => {
  it('keeps the taskItem name', () => {
    expect(TaskItemWithId.name).toBe('taskItem');
  });

  it('stamps a non-empty id on a task item that lacks one', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'todo' }] }] },
          ],
        },
      ],
    });
    const json = editor.getJSON() as {
      content?: { type: string; content?: { type: string; attrs?: { id?: unknown } }[] }[];
    };
    const item = json.content?.[0]?.content?.[0];
    expect(item?.type).toBe('taskItem');
    expect(typeof item?.attrs?.id).toBe('string');
    expect((item?.attrs?.id as string).length).toBeGreaterThan(0);
    editor.destroy();
  });

  it('preserves an existing id rather than overwriting it', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: true, id: 'keep-me' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }] },
          ],
        },
      ],
    });
    const json = editor.getJSON() as {
      content?: { content?: { attrs?: { id?: unknown } }[] }[];
    };
    expect(json.content?.[0]?.content?.[0]?.attrs?.id).toBe('keep-me');
    editor.destroy();
  });

  it('re-stamps duplicated ids so every task item id is unique (Enter-split copies attrs)', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: false, id: 'dup' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }] },
            { type: 'taskItem', attrs: { checked: true, id: 'dup' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'second' }] }] },
          ],
        },
      ],
    });
    const json = editor.getJSON() as {
      content?: { content?: { attrs?: { id?: unknown } }[] }[];
    };
    const items = json.content?.[0]?.content ?? [];
    const ids = items.map((i) => i.attrs?.id as string);
    expect(ids[0]).toBe('dup'); // first keeps its id
    expect(ids[1]).not.toBe('dup'); // duplicate re-stamped
    expect(ids[1].length).toBeGreaterThan(0);
    editor.destroy();
  });

  it('checkbox click cycles visuals in step with state: open → doing → done → open', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: false, id: 't1', state: 'open' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cycle me' }] }] },
          ],
        },
      ],
    });
    document.body.appendChild(editor.view.dom); // change events need a connected tree
    const li = editor.view.dom.querySelector('li[data-type="taskItem"]') as HTMLLIElement;
    const input = li.querySelector('input[type="checkbox"]') as HTMLInputElement;

    // open → doing: box shows indeterminate, not checked
    input.click();
    expect(li.dataset.state).toBe('doing');
    expect(input.indeterminate).toBe(true);
    expect(input.checked).toBe(false);

    // doing → done: box shows checked (this is the strikethrough/checkbox desync bug)
    input.click();
    expect(li.dataset.state).toBe('done');
    expect(li.dataset.checked).toBe('true');
    expect(input.checked).toBe(true);
    expect(input.indeterminate).toBe(false);

    // done → open: box clears
    input.click();
    expect(li.dataset.state).toBe('open');
    expect(input.checked).toBe(false);
    expect(input.indeterminate).toBe(false);
    editor.view.dom.remove();
    editor.destroy();
  });

  it('serializes the id to a data-id attribute', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: false, id: 'abc-123' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] },
          ],
        },
      ],
    });
    expect(editor.getHTML()).toContain('data-id="abc-123"');
    editor.destroy();
  });
});
