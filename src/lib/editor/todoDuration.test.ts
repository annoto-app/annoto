// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor, getSchema, type Extensions } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { extractTodos, setTodoDue, setTodoState, todoDueIn } from './doc';
import { pillAttrs, pillDuration, pillRule, pillTime, successorTaskId, todoPill, withRuleAttrs, withTimeAttrs, withoutRuleAttrs } from './repeatTodo';
import { richDocExtensions } from './extensions';
import { DueDate } from './DueDateNode';
import { fromEditorDoc, toEditorDoc } from './unknownContent';
import { mergeDoc } from '../sync/mergeDoc';
import { docToMarkdown } from '../export/markdown';
import { parseMarkdown } from './markdown/parseMarkdown';
import type { RepeatRule } from '../tasks/repeat';

// A to-do's length: the `duration` attribute on its date pill, with a copy in `label` like its time (#67).

const TODAY = '2026-12-05';
const MONDAYS: RepeatRule = { freq: 'weekly', interval: 1, days: [1] };
type Json = ProseMirrorJSON;

const text = (t: string): Json => ({ type: 'text', text: t });
const pill = (attrs: Record<string, unknown>): Json => ({ type: 'dueDate', attrs });
const item = (id: string, ...line: Json[]): Json => ({
  type: 'taskItem', attrs: { id, state: 'open', checked: false }, content: [{ type: 'paragraph', content: line }],
});
const docOf = (...items: Json[]): Json => ({ type: 'doc', content: [{ type: 'taskList', content: items }] });
const items = (doc: Json): Json[] => doc.content![0].content!;

describe('the length on a date pill', () => {
  it('goes with a time, as an attribute and a DURATION part in the label copy', () => {
    expect(pillAttrs('2026-12-07', 'Dec 7', MONDAYS, '09:30', 45)).toEqual({
      date: '2026-12-07', label: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=30;DURATION=PT45M',
      repeat: 'FREQ=WEEKLY;BYDAY=MO', time: '09:30', duration: 45,
    });
    // No time, no length; and a length that is not whole minutes of a day is not one.
    expect(pillAttrs('2026-12-07', 'Dec 7', null, null, 45)).toMatchObject({ label: 'Dec 7', duration: null });
    expect(pillAttrs('2026-12-07', '', null, '09:00', 0).duration).toBeNull();
    expect(pillAttrs('2026-12-07', '', null, '09:00', 1441).duration).toBeNull();
  });

  it('reads back from the label an older version kept, and the rule and time still read', () => {
    const { label } = pillAttrs('2026-12-07', '', MONDAYS, '09:30', 45);
    const kept = { date: '2026-12-07', label };
    expect(pillDuration(kept)).toBe(45);
    expect(pillTime(kept)).toBe('09:30');
    expect(pillRule(kept)).toEqual(MONDAYS);
    expect(pillDuration({ date: '2026-12-07', label: 'DURATION=PT45M' })).toBeNull(); // no time: no length
    expect(pillDuration({ date: '2026-12-07', time: '09:00', duration: 'long' })).toBeNull();
  });

  it('is still a time and a rule to how Annoto 0.4.0 reads the label', () => {
    // 0.4.0's reading: BYHOUR/BYMINUTE anywhere in the label, and its rule from `repeat` first.
    const { label } = pillAttrs('2026-12-07', '', null, '09:30', 45);
    expect(/(?:^|;)BYHOUR=(\d{1,2})(?:;|$)/.exec(String(label))?.[1]).toBe('9');
    expect(/(?:^|;)BYMINUTE=(\d{1,2})(?:;|$)/.exec(String(label))?.[1]).toBe('30');
  });

  it('stays when the rule or the time changes, and goes when the time does', () => {
    const attrs = pillAttrs('2026-12-07', '', null, '09:30', 45);
    expect(pillDuration(withRuleAttrs(attrs, MONDAYS))).toBe(45);
    expect(pillDuration(withoutRuleAttrs(withRuleAttrs(attrs, MONDAYS)))).toBe(45);
    expect(pillDuration(withTimeAttrs(attrs, '14:00'))).toBe(45);
    expect(withTimeAttrs(attrs, null)).toMatchObject({ time: null, duration: null, label: '2026-12-07' });
  });

  it('is in every to-do read from a note', () => {
    const doc = docOf(item('a', text('Write '), pill(pillAttrs('2026-12-07', '', null, '09:30', 90))), item('b', text('Read')));
    expect(extractTodos(doc).map((t) => [t.taskId, t.time, t.duration])).toEqual([['a', '09:30', 90], ['b', null, null]]);
  });

  it('carries to the next occurrence of a repeating to-do', () => {
    const doc = docOf(item('a', text('Standup '), pill(pillAttrs('2026-12-07', '', MONDAYS, '09:30', 15))));
    const next = items(setTodoState(doc, 'a', 'done', TODAY))[1];
    expect(next.attrs?.id).toBe(successorTaskId('a'));
    expect(todoPill(next)!.attrs).toMatchObject({ date: '2026-12-14', time: '09:30', duration: 15 });
  });
});

describe('setTodoDue', () => {
  it('gives a to-do without a date a pill at the end of its first line', () => {
    const doc = setTodoDue(docOf(item('a', text('Write'))), 'a', { date: '2026-12-07', time: '10:00', duration: 60 }, TODAY);
    expect(items(doc)[0].content![0].content).toEqual([
      text('Write'), text(' '), pill({ date: '2026-12-07', label: 'BYHOUR=10;BYMINUTE=0;DURATION=PT60M', repeat: null, time: '10:00', duration: 60 }),
    ]);
  });

  it('changes the pill in its place and keeps its rule and what a newer Annoto wrote on it', () => {
    const old = { ...pillAttrs('2026-12-07', '', MONDAYS, '09:00', 30), colour: 'teal' };
    const doc = docOf(item('a', pill(old), text(' Standup')));
    const [first, after] = items(setTodoDue(doc, 'a', { date: '2026-12-08', time: '11:15' }, TODAY))[0].content![0].content!;
    expect(first.attrs).toMatchObject({ date: '2026-12-08', time: '11:15', duration: 30, repeat: 'FREQ=WEEKLY;BYDAY=MO', colour: 'teal' });
    expect(after).toEqual(text(' Standup'));
  });

  it('keeps the time and the length a change leaves out, drops the length with the time, and takes the pill off', () => {
    const doc = docOf(item('a', text('Write '), pill(pillAttrs('2026-12-07', '', null, '09:30', 45))));
    const read = (d: Json) => extractTodos(d).map((t) => [t.date, t.time, t.duration])[0];
    expect(read(setTodoDue(doc, 'a', { date: '2026-12-09' }, TODAY))).toEqual(['2026-12-09', '09:30', 45]);
    expect(read(setTodoDue(doc, 'a', { date: '2026-12-07', duration: 90 }, TODAY))).toEqual(['2026-12-07', '09:30', 90]);
    expect(read(setTodoDue(doc, 'a', { date: '2026-12-07', duration: null }, TODAY))).toEqual(['2026-12-07', '09:30', null]);
    expect(read(setTodoDue(doc, 'a', { date: '2026-12-07', time: null }, TODAY))).toEqual(['2026-12-07', null, null]);
    expect(read(setTodoDue(doc, 'a', { date: null }, TODAY))).toEqual([null, null, null]);
  });

  it('leaves other to-dos, and nested ones, alone', () => {
    const nested: Json = { type: 'taskList', content: [item('child', text('Inner '), pill({ date: '2026-12-01', label: '' }))] };
    const parent: Json = { ...item('a', text('Outer')), content: [...item('a', text('Outer')).content!, nested] };
    const doc = setTodoDue(docOf(parent, item('b', text('Other'))), 'a', { date: '2026-12-07', time: '09:00' }, TODAY);
    expect(extractTodos(doc).map((t) => [t.taskId, t.date, t.time])).toEqual([['a', '2026-12-07', '09:00'], ['child', '2026-12-01', null], ['b', null, null]]);
  });
});

describe('todoDueIn', () => {
  it('reads a to-do\'s own pill, for putting it back: no pill is no date', () => {
    const doc = docOf(item('a', text('Write '), pill(pillAttrs('2026-12-07', '', null, '09:30', 45))), item('b', text('Read')));
    expect(todoDueIn(doc, 'a')).toEqual({ date: '2026-12-07', time: '09:30', duration: 45 });
    expect(todoDueIn(doc, 'b')).toEqual({ date: null, time: null, duration: null });
    expect(todoDueIn(doc, 'gone')).toBeNull();
    // Putting it back as read gives the same to-do.
    const moved = setTodoDue(doc, 'b', { date: '2026-12-08', time: '10:00' }, TODAY);
    expect(extractTodos(setTodoDue(moved, 'b', todoDueIn(doc, 'b')!, TODAY))[1]).toMatchObject({ date: null, time: null });
  });
});

describe('a length and older versions, sync and Markdown', () => {
  let editor: Editor | null = null;
  afterEach(() => { editor?.destroy(); editor = null; });

  /** The editor of Annoto 0.4.0: its date pill knows `time`, not `duration`. */
  const olderExtensions = (): Extensions => richDocExtensions('').map((ext) => (ext.name === 'dueDate'
    ? DueDate.extend({
      addAttributes() {
        const { duration: _drop, ...rest } = (this.parent?.() ?? {}) as Record<string, unknown>;
        return rest;
      },
    })
    : ext));

  it('an older editor keeps the length through an edit of the note', () => {
    const extensions = olderExtensions();
    expect(getSchema(extensions).nodes.dueDate.spec.attrs).not.toHaveProperty('duration');
    const stored = docOf(item('a', text('Write '), pill(pillAttrs('2026-12-07', '', null, '09:30', 45))));
    editor = new Editor({ extensions, content: toEditorDoc(stored, getSchema(extensions)) });
    editor.chain().focus('end').insertContent(' more').run();
    const saved = fromEditorDoc(editor.getJSON() as Json);
    expect(JSON.stringify(saved)).toContain(' more');
    expect(extractTodos(saved).map((t) => [t.time, t.duration])).toEqual([['09:30', 45]]);
  });

  it('a length set on one device and a tick on another both land', () => {
    const base = docOf(item('a', text('Write')), item('b', text('Read')));
    const local = setTodoDue(base, 'a', { date: '2026-12-07', time: '09:00', duration: 90 }, TODAY);
    const remote = setTodoState(base, 'b', 'done', TODAY);
    const merged = mergeDoc(base, local, remote);
    expect(merged.conflict).toBe(false);
    expect(extractTodos(merged.doc).map((t) => [t.taskId, t.state, t.time, t.duration])).toEqual([['a', 'open', '09:00', 90], ['b', 'done', null, null]]);
  });

  it('exports as ⏰ start-end and imports back', () => {
    const doc = docOf(item('a', text('Write '), pill(pillAttrs('2026-12-07', '', null, '23:30', 60))));
    const md = docToMarkdown(doc, { link: (_id, label) => label, file: () => null, collectionName: () => null });
    expect(md).toBe('- [ ] Write ⏰ 23:30-00:30 📅 2026-12-07');
    const back: Json = { type: 'doc', content: parseMarkdown(md) };
    expect(extractTodos(back).map((t) => [t.time, t.duration])).toEqual([['23:30', 60]]);
  });
});
