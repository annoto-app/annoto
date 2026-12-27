import { describe, it, expect } from 'vitest';
import { extractTodos, linkTodo, todoContexts, unlinkTodo } from './doc';
import type { ProseMirrorJSON } from '../../types/domain';

const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });
const p = (t: string): ProseMirrorJSON => ({ type: 'paragraph', content: [text(t)] });
const item = (id: string, ...rest: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'taskItem', attrs: { id, state: 'open' }, content: [p(id), ...rest] });
const list = (...items: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'taskList', content: items });
const heading = (t: string): ProseMirrorJSON => ({ type: 'heading', attrs: { level: 2 }, content: [text(t)] });
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });

describe('todoContexts', () => {
  const over = (d: ProseMirrorJSON) => Object.fromEntries([...todoContexts(d)].map(([id, c]) => [id, c.over.text]));

  it('gives the heading, and a line ending in a colon right before the list', () => {
    expect(over(doc(heading('Website relaunch'), list(item('a')), p('For the kitchen:'), list(item('b')), p('A quiet day with Ada.'), list(item('c')), heading('Notes'), list(item('d'))))).toEqual({ a: 'Website relaunch', b: 'Website relaunch\nFor the kitchen:', c: 'Website relaunch', d: 'Notes' });
  });

  it('gives a nested to-do the one it is under', () => {
    expect(over(doc(list(item('Plan the relaunch', list(item('b'))))))).toMatchObject({ b: 'Plan the relaunch' });
  });

  it('gives the notes linked to, in the line itself and in what stands over it', () => {
    const link = (id: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: id, label: id } }, text(':')] });
    const at = todoContexts(doc(link('house'), list({ type: 'taskItem', attrs: { id: 'a' }, content: [link('ada'), link('not-this-one')] })));
    expect(at.get('a')).toEqual({ links: ['ada'], over: { text: 'house:', links: ['house'] } });
  });
});

describe('linkTodo', () => {
  const before = doc(list(item('a', p('a note under it')), item('b')));

  it('ends the line with a link, and leaves the rest alone', () => {
    const after = linkTodo(before, 'a', 'web', 'Website relaunch');
    expect(extractTodos(after).map((t) => t.text)).toEqual(['a · Website relaunch', 'b']);
    expect(after.content![0].content![0].content![1]).toEqual(p('a note under it'));
  });

  it('is taken back as it was, unless the line was changed since', () => {
    const after = linkTodo(before, 'a', 'web', 'Website relaunch');
    expect(unlinkTodo(after, 'a', 'web')).toEqual(before);
    expect(unlinkTodo(after, 'a', 'other')).toEqual(after);
    expect(unlinkTodo(before, 'a', 'web')).toEqual(before);
  });

  it('is taken back also once the editor has joined the text before the link, and a typed link is left alone', () => {
    const web = { type: 'wikilink', attrs: { targetId: 'web', label: 'Website relaunch' } };
    const line = (...content: ProseMirrorJSON[]) => doc(list({ type: 'taskItem', attrs: { id: 'a', state: 'open' }, content: [{ type: 'paragraph', content }] }));
    expect(unlinkTodo(line(text('Fix the footer · '), web), 'a', 'web')).toEqual(line(text('Fix the footer')));
    expect(unlinkTodo(line(text('Open the '), web), 'a', 'web')).toEqual(line(text('Open the '), web));
  });
});
