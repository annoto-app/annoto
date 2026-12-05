import { describe, it, expect } from 'vitest';
import { getSchema, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import type { ProseMirrorJSON } from '../../types/domain';
import { extractTodos, setTodoState } from './doc';
import { mergeDoc } from '../sync/mergeDoc';
import { pillAttrs, successorTaskId, todoPill } from './repeatTodo';
import type { RepeatRule } from '../tasks/repeat';

const TODAY = '2026-12-05'; // a Saturday
const MONDAYS: RepeatRule = { freq: 'weekly', interval: 1, days: [1] };

function todo(id: string, text: string, opts: { state?: string; date?: string; rule?: RepeatRule | null; extra?: ProseMirrorJSON[] } = {}): ProseMirrorJSON {
  const state = opts.state ?? 'open';
  const line: ProseMirrorJSON[] = [{ type: 'text', text }];
  if (opts.date) line.push({ type: 'text', text: ' ' }, { type: 'dueDate', attrs: pillAttrs(opts.date, opts.date, opts.rule ?? null) });
  return {
    type: 'taskItem',
    attrs: { id, state, checked: state === 'done' },
    content: [{ type: 'paragraph', content: line }, ...(opts.extra ?? [])],
  };
}

const docOf = (...items: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'taskList', content: items }] });
const items = (doc: ProseMirrorJSON): ProseMirrorJSON[] => doc.content![0].content!;

describe('setTodoState on a repeating to-do', () => {
  const doc = docOf(todo('a', 'Water the plants', { date: '2026-12-07', rule: MONDAYS }), todo('b', 'Call Ada'));

  it('done adds the next occurrence right after, due on the next date, and moves the rule to it', () => {
    const next = setTodoState(doc, 'a', 'done', TODAY);
    const [done, upcoming, other] = items(next);
    expect(done.attrs).toMatchObject({ id: 'a', state: 'done', checked: true });
    expect(todoPill(done)!.attrs).toMatchObject({ date: '2026-12-07', repeat: null });
    expect(upcoming.attrs).toMatchObject({ id: successorTaskId('a'), state: 'open', checked: false });
    expect(todoPill(upcoming)!.attrs).toMatchObject({ date: '2026-12-14', repeat: 'FREQ=WEEKLY;BYDAY=MO' });
    expect(other.attrs?.id).toBe('b');
    expect(extractTodos(next).map((t) => [t.text, t.state, t.date, t.repeat])).toEqual([
      ['Water the plants', 'done', '2026-12-07', null],
      ['Water the plants', 'open', '2026-12-14', 'FREQ=WEEKLY;BYDAY=MO'],
      ['Call Ada', 'open', null, null],
    ]);
  });

  it('back to open while the next one is untouched takes it away and gives the rule back', () => {
    const done = setTodoState(doc, 'a', 'done', TODAY);
    expect(setTodoState(done, 'a', 'open', TODAY)).toEqual(
      docOf(todo('a', 'Water the plants', { date: '2026-12-07', rule: MONDAYS }), todo('b', 'Call Ada')),
    );
  });

  it('ticking twice never leaves two', () => {
    let d = doc;
    for (const s of ['done', 'open', 'done', 'open', 'done'] as const) d = setTodoState(d, 'a', s, TODAY);
    expect(extractTodos(d).filter((t) => t.state === 'open' && t.text === 'Water the plants')).toHaveLength(1);
    expect(items(d)).toHaveLength(3);
  });

  it('done again (already done) changes nothing', () => {
    const done = setTodoState(doc, 'a', 'done', TODAY);
    expect(setTodoState(done, 'a', 'done', TODAY)).toEqual(done);
  });

  it('doing is not done: no next occurrence yet', () => {
    expect(items(setTodoState(doc, 'a', 'doing', TODAY))).toHaveLength(2);
  });

  it('keeps an edited next occurrence when the done one goes back to open', () => {
    const done = setTodoState(doc, 'a', 'done', TODAY);
    const edited: ProseMirrorJSON = docOf(items(done)[0], {
      ...items(done)[1],
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Water the plants and the garden' }] }],
    }, items(done)[2]);
    const reopened = setTodoState(edited, 'a', 'open', TODAY);
    expect(items(reopened)).toHaveLength(3);
    expect(todoPill(items(reopened)[0])!.attrs?.repeat).toBeNull();
  });

  it('keeps a next occurrence already ticked', () => {
    let d = setTodoState(doc, 'a', 'done', TODAY);
    d = setTodoState(d, successorTaskId('a'), 'done', TODAY);
    expect(items(d)).toHaveLength(4);
    expect(items(setTodoState(d, 'a', 'open', TODAY))).toHaveLength(4);
  });

  it('leaves the to-do and its notes alone when it does not repeat', () => {
    const plain = docOf(todo('a', 'Plain', { date: '2026-12-07' }));
    expect(items(setTodoState(plain, 'a', 'done', TODAY))).toHaveLength(1);
  });

  it('copies only the first line: nested to-dos stay with the done one', () => {
    const nested = docOf(todo('a', 'Weekly review', {
      date: '2026-12-07', rule: MONDAYS,
      extra: [{ type: 'taskList', content: [todo('a1', 'Inbox zero')] }],
    }));
    const [done, next] = items(setTodoState(nested, 'a', 'done', TODAY));
    expect(done.content).toHaveLength(2);
    expect(next.content).toHaveLength(1);
  });

  it('works on a nested repeating to-do, inside its own list', () => {
    const nested = docOf(todo('p', 'Home', {
      extra: [{ type: 'taskList', content: [todo('c', 'Bins out', { date: '2026-12-07', rule: MONDAYS })] }],
    }));
    const inner = items(setTodoState(nested, 'c', 'done', TODAY))[0].content![1].content!;
    expect(inner.map((i) => i.attrs?.id)).toEqual(['c', successorTaskId('c')]);
  });

  it('reads a rule an older version kept only in the label', () => {
    const old = docOf({
      type: 'taskItem',
      attrs: { id: 'a', state: 'open', checked: false },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rent' }, { type: 'dueDate', attrs: { date: '2026-12-01', label: 'FREQ=MONTHLY;BYMONTHDAY=1' } }] }],
    });
    expect(extractTodos(old)[0].repeat).toBe('FREQ=MONTHLY;BYMONTHDAY=1');
    expect(todoPill(items(setTodoState(old, 'a', 'done', TODAY))[1])!.attrs?.date).toBe('2027-01-01');
  });

  it('survives an older version\'s editor, which drops the attribute it does not know', () => {
    // The pill as a version before repeats defined it: date and label only.
    const OldDueDate = Node.create({
      name: 'dueDate', group: 'inline', inline: true, atom: true,
      addAttributes: () => ({ date: { default: null }, label: { default: '' } }),
    });
    const oldSchema = getSchema([StarterKit, TaskList, TaskItem.extend({ addAttributes() {
      return { ...this.parent?.(), id: { default: null }, state: { default: null } };
    } }).configure({ nested: true }), OldDueDate]);
    const saved = oldSchema.nodeFromJSON(doc).toJSON() as ProseMirrorJSON;
    expect(JSON.stringify(saved)).not.toContain('"repeat"');
    expect(extractTodos(saved)[0].repeat).toBe('FREQ=WEEKLY;BYDAY=MO');
  });

  it('two devices ticking the same to-do merge into one next occurrence', () => {
    const local = setTodoState(doc, 'a', 'done', TODAY);
    const remote = setTodoState(doc, 'a', 'done', TODAY);
    const merged = mergeDoc(doc, local, remote);
    expect(merged.conflict).toBe(false);
    expect(items(merged.doc)).toHaveLength(3);
  });

  it('a successor id is stable and differs from its source', () => {
    expect(successorTaskId('a')).toBe(successorTaskId('a'));
    expect(successorTaskId('a')).not.toBe(successorTaskId('b'));
    expect(successorTaskId(successorTaskId('a'))).not.toBe(successorTaskId('a'));
    expect(successorTaskId('a')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});
