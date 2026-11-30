import { describe, it, expect } from 'vitest';
import { feedTodoBlock, noteTitled, todoBlock } from './todo';
import { askData, feed, obj } from '../home/fixtures';

describe('todoBlock', () => {
  it('builds a linked todo without a date pill for → Daily', () => {
    const b = todoBlock({ text: 'Check OEM build', url: 'https://x.slack.com/a', date: null }, '2026-10-18', 't1');
    expect(b).toEqual({ type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 't1', state: 'open', checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Check OEM build', marks: [{ type: 'link', attrs: { href: 'https://x.slack.com/a' } }] }] }] }] });
  });

  it('appends a dueDate pill labelled like the @date token', () => {
    const b = todoBlock({ text: 'Send slides', url: null, date: '2026-10-19' }, '2026-10-18', 't2');
    const para = b.content![0].content![0];
    expect(para.content).toEqual([
      { type: 'text', text: 'Send slides' },
      { type: 'text', text: ' ' },
      { type: 'dueDate', attrs: { date: '2026-10-19', label: 'Oct 19' } },
    ]);
  });

  it('generates an id when none is given', () => {
    const b = todoBlock({ text: 'x', url: null, date: null }, '2026-10-18');
    expect(b.content![0].attrs!.id).toMatch(/^[0-9a-f-]{36}$/i);
  });
});

describe('feedTodoBlock', () => {
  const notes = (n: string) => (n === 'Tom' ? { id: 'o-tom', title: 'Tom' } : n === 'Orion Pro' ? { id: 'o-orion', title: 'Orion Pro' } : null);

  it('puts who, where, when, the project, the link, the quote and the refs under the todo, linking existing notes', () => {
    const ask = feed('a', askData({ whoOrg: 'Northwind', askedAt: '2026-10-13T09:00:00.000Z', excerpt: 'Is the logo the only blocker?', related: ['APP-2508'] }), {
      who: 'Tom', where: '#orion-pro', url: 'https://slack.com/t', title: 'Confirm the knob',
    });
    const b = feedTodoBlock(ask, { id: 'orion-pro', name: 'Orion Pro' }, null, '2026-10-19', 't1', notes);
    const item = b.content![0];
    expect(item.attrs).toEqual({ id: 't1', state: 'open', checked: false });
    const [title, line, quote, also] = item.content!;
    expect(title).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'Confirm the knob' }] });
    expect(line.content).toEqual([
      { type: 'wikilink', attrs: { targetId: 'o-tom', label: 'Tom' } },
      { type: 'text', text: ' (Northwind) · #orion-pro · Tue, Oct 13 · ' },
      { type: 'wikilink', attrs: { targetId: 'o-orion', label: 'Orion Pro' } },
      { type: 'text', text: ' · ' },
      { type: 'text', text: 'Open in Slack ↗', marks: [{ type: 'link', attrs: { href: 'https://slack.com/t' } }] },
    ]);
    expect(quote).toEqual({ type: 'paragraph', content: [{ type: 'text', text: '“Is the logo the only blocker?”', marks: [{ type: 'italic' }] }] });
    expect(also).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'also APP-2508' }] });
  });

  it('without notes, link, quote or refs: plain names and only the lines it has; a date adds the pill', () => {
    const ask = feed('m', askData({ askedAt: null }), { source: 'gmail', who: 'Jordan Blake', title: 'Fix the ticket' });
    const b = feedTodoBlock(ask, null, '2026-10-20', '2026-10-19', 't2', () => null);
    const [title, line, ...rest] = b.content![0].content!;
    expect(title.content!.map((n) => n.type)).toEqual(['text', 'text', 'dueDate']);
    expect(line.content).toEqual([{ type: 'text', text: 'Jordan Blake · Email' }]);
    expect(rest).toEqual([]);
  });
});

describe('noteTitled', () => {
  it('finds a note by title ignoring case and spaces, never a daily note or an inbox capture', () => {
    const objects = [obj('d', 'daily', 'Tom'), { ...obj('i', 'page', 'Tom'), inbox: true }, obj('t', 'page', ' tom ')];
    expect(noteTitled(objects, 'daily', 'TOM')).toEqual({ id: 't', title: ' tom ' });
    expect(noteTitled(objects, 'daily', 'Ada')).toBeNull();
  });
});
