import { describe, it, expect } from 'vitest';
import { getSchema, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import type { ProseMirrorJSON } from '../../types/domain';
import { extractTodos, setTodoDue, setTodoState } from './doc';
import { mergeDoc } from '../sync/mergeDoc';
import { pillAttrs, pillRule, pillTime, successorTaskId, todoPill, withRuleAttrs, withTimeAttrs, withoutRuleAttrs } from './repeatTodo';
import type { RepeatRule } from '../tasks/repeat';

const TODAY = '2026-12-05'; // a Saturday
const DAILY: RepeatRule = { freq: 'daily', interval: 1 };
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

  it('keeps a next occurrence whose day or time was changed', () => {
    const done = setTodoState(docOf(todo('a', 'Stretch', { date: TODAY, rule: DAILY })), 'a', 'done', TODAY);
    const next = successorTaskId('a');
    expect(items(setTodoState(setTodoDue(done, next, '2027-01-04', undefined, TODAY), 'a', 'open', TODAY))).toHaveLength(2);
    expect(items(setTodoState(setTodoDue(done, next, '2026-12-06', '09:30', TODAY), 'a', 'open', TODAY))).toHaveLength(2);
  });

  it('takes an untouched next occurrence away on a later day too', () => {
    const done = setTodoState(docOf(todo('a', 'Stretch', { date: TODAY, rule: DAILY })), 'a', 'done', TODAY);
    expect(items(setTodoState(done, 'a', 'open', '2026-12-09'))).toHaveLength(1);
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

describe('a to-do\'s time on its date pill', () => {
  const timed = (time: string | null, rule: RepeatRule | null = MONDAYS): ProseMirrorJSON => docOf({
    type: 'taskItem',
    attrs: { id: 'a', state: 'open', checked: false },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Standup' }, { type: 'dueDate', attrs: pillAttrs('2026-12-07', '', rule, time) }] }],
  });

  it('writes the time and a copy in the label, as RRULE parts after the rule', () => {
    expect(pillAttrs('2026-12-07', 'Dec 7', MONDAYS, '09:30')).toEqual({
      date: '2026-12-07', label: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=30', repeat: 'FREQ=WEEKLY;BYDAY=MO', time: '09:30',
    });
    expect(pillAttrs('2026-12-07', 'Dec 7', null, '18:05').label).toBe('BYHOUR=18;BYMINUTE=5');
    expect(pillAttrs('2026-12-07', 'Dec 7', null, null)).toEqual({ date: '2026-12-07', label: 'Dec 7', repeat: null, time: null });
  });

  it('reads the time and rule an older version kept only in the label', () => {
    const attrs = { date: '2026-12-07', label: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=30' };
    expect(pillTime(attrs)).toBe('09:30');
    expect(pillRule(attrs)).toEqual(MONDAYS);
    expect(pillTime({ date: '2026-12-07', label: 'Tomorrow' })).toBeNull();
    expect(pillTime({ date: '2026-12-07', label: 'BYHOUR=25;BYMINUTE=0' })).toBeNull();
  });

  it('survives an older version\'s editor, which drops the time attribute', () => {
    const OldDueDate = Node.create({
      name: 'dueDate', group: 'inline', inline: true, atom: true,
      addAttributes: () => ({ date: { default: null }, label: { default: '' }, repeat: { default: null } }),
    });
    const oldSchema = getSchema([StarterKit, TaskList, TaskItem.extend({ addAttributes() {
      return { ...this.parent?.(), id: { default: null }, state: { default: null } };
    } }).configure({ nested: true }), OldDueDate]);
    const saved = oldSchema.nodeFromJSON(timed('07:45')).toJSON() as ProseMirrorJSON;
    expect(JSON.stringify(saved)).not.toContain('"time"');
    expect(extractTodos(saved)[0]).toEqual(expect.objectContaining({ date: '2026-12-07', time: '07:45', repeat: 'FREQ=WEEKLY;BYDAY=MO' }));
  });

  it('stays through Don\'t repeat and a new rule; No time takes it off and keeps the rule', () => {
    const attrs = pillAttrs('2026-12-07', '', MONDAYS, '09:30');
    expect(pillTime(withoutRuleAttrs(attrs))).toBe('09:30');
    expect(pillRule(withoutRuleAttrs(attrs))).toBeNull();
    expect(pillTime(withRuleAttrs(attrs, { freq: 'daily', interval: 1 }))).toBe('09:30');
    const untimed = withTimeAttrs(attrs, null);
    expect([pillTime(untimed), pillRule(untimed), untimed.label]).toEqual([null, MONDAYS, 'FREQ=WEEKLY;BYDAY=MO']);
  });

  it('the next occurrence of a repeating to-do keeps its time', () => {
    const next = items(setTodoState(timed('09:30'), 'a', 'done', TODAY))[1];
    expect(extractTodos(docOf(next))[0]).toEqual(expect.objectContaining({ date: '2026-12-14', time: '09:30' }));
  });
});
