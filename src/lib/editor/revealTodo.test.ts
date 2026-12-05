// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { REVEAL_TODO_EVENT, revealTodo, takePendingReveal, todoLineEnd, type RevealTodo } from './revealTodo';

const schema = getSchema(richDocExtensions('p'));

describe('revealTodo', () => {
  it('finds the end of a to-do\'s first line, nested ones too', () => {
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'taskList', content: [
      { type: 'taskItem', attrs: { id: 'a' }, content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Call' }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 'b' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ada' }] }] }] },
      ] },
    ] }] });
    expect(doc.textBetween(todoLineEnd(doc, 'a')! - 4, todoLineEnd(doc, 'a')!)).toBe('Call');
    expect(doc.textBetween(todoLineEnd(doc, 'b')! - 3, todoLineEnd(doc, 'b')!)).toBe('Ada');
    expect(todoLineEnd(doc, 'gone')).toBeNull();
  });

  it('an open editor takes it; otherwise it waits for that note\'s editor, once', () => {
    const take = (e: Event) => {
      const d = (e as CustomEvent<RevealTodo>).detail;
      if (d.objectId === 'open') d.handled = true;
    };
    document.addEventListener(REVEAL_TODO_EVENT, take);
    revealTodo('open', 't1');
    expect(takePendingReveal('open')).toBeNull();
    revealTodo('closed', 't2');
    expect(takePendingReveal('other')).toBeNull();
    expect(takePendingReveal('closed')).toBe('t2');
    expect(takePendingReveal('closed')).toBeNull();
    document.removeEventListener(REVEAL_TODO_EVENT, take);
  });
});
