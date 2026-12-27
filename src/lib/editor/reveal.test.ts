// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { lineStart, REVEAL_EVENT, revealLine, revealTodo, takePendingReveal, todoLineEnd, type RevealRequest } from './reveal';

const schema = getSchema(richDocExtensions('p'));

describe('reveal', () => {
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
      const d = (e as CustomEvent<RevealRequest>).detail;
      if (d.objectId === 'open') d.handled = true;
    };
    document.addEventListener(REVEAL_EVENT, take);
    revealTodo('open', 't1');
    expect(takePendingReveal('open')).toBeNull();
    revealTodo('closed', 't2');
    expect(takePendingReveal('other')).toBeNull();
    expect(takePendingReveal('closed')).toEqual({ taskId: 't2' });
    expect(takePendingReveal('closed')).toBeNull();
    revealLine('closed', 'Beans');
    expect(takePendingReveal('closed')).toEqual({ line: 'Beans' });
    document.removeEventListener(REVEAL_EVENT, take);
  });

  it('finds the paragraph or list line that holds a line of the note\'s text, a link read by its name', () => {
    const p = (...content: object[]) => ({ type: 'paragraph', content });
    const text = (t: string) => ({ type: 'text', text: t });
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      p(text('The budget is fixed. Maya  books the venue.')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('Ask '), { type: 'wikilink', attrs: { targetId: 'x', label: 'Sam Lee' } }, text(' about the trains'))] }] },
    ] });
    const at = (line: string) => { const pos = lineStart(doc, line); return pos === null ? null : doc.resolve(pos).parent.textContent; };
    expect(at('Maya books the venue.')).toBe('The budget is fixed. Maya  books the venue.');
    expect(at('Ask Sam Lee about the trains')).toBe('Ask  about the trains');
    expect(at('Not there')).toBeNull();
    expect(at(' ')).toBeNull();
  });
});
