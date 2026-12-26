import { describe, it, expect } from 'vitest';
import { docPlainText } from './doc';
import { backlinkMentions, backlinkSnippet, backlinkSnippets } from './doc';
import { blocksToDoc } from './doc';
import { extractTodos, setTodoDue, setTodoState } from './doc';
import { promoteTodoToEmbed } from './doc';
import { dedupeTodoIds } from './doc';
import { extractDatedLines } from './doc';
import type { Block, ProseMirrorJSON } from '../../types/domain';

describe('setTodoDue', () => {
  const TODAY = '2026-12-16';
  const todo = (content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 't1', state: 'open' }, content: [{ type: 'paragraph', content }] }] }] });
  const line = (doc: ProseMirrorJSON) => doc.content![0].content![0].content![0].content!;
  const read = (doc: ProseMirrorJSON) => extractTodos(doc)[0];

  it('gives a to-do without a date one at the end of its line', () => {
    const next = setTodoDue(todo([{ type: 'text', text: 'Call Maya' }]), 't1', '2026-12-17', undefined, TODAY);
    expect(line(next).map((n) => n.type)).toEqual(['text', 'text', 'dueDate']);
    expect(read(next)).toMatchObject({ text: 'Call Maya', date: '2026-12-17' });
  });

  it('moves a date where it stands, keeping its time and its repeat', () => {
    const pill = { type: 'dueDate', attrs: { date: '2026-12-14', label: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0', repeat: 'FREQ=DAILY', time: '09:00' } };
    const doc = todo([{ type: 'text', text: 'Call ' }, pill, { type: 'text', text: ' Maya' }]);
    const next = setTodoDue(doc, 't1', '2026-12-17', undefined, TODAY);
    expect(line(next).map((n) => n.type)).toEqual(['text', 'dueDate', 'text']);
    expect(read(next)).toMatchObject({ date: '2026-12-17', time: '09:00', repeat: 'FREQ=DAILY' });
    expect(read(doc).date).toBe('2026-12-14'); // the original is untouched
  });

  it('adds no space however often it is moved, taken off and put back', () => {
    const once = setTodoDue(todo([{ type: 'text', text: 'Call Maya' }]), 't1', '2026-12-17', undefined, TODAY);
    const moved = setTodoDue(setTodoDue(once, 't1', '2026-12-18', undefined, TODAY), 't1', '2026-12-17', undefined, TODAY);
    expect(moved).toEqual(once);
    const back = setTodoDue(setTodoDue(once, 't1', null, undefined, TODAY), 't1', '2026-12-17', undefined, TODAY);
    expect(back).toEqual(once);
  });

  it('takes every date off a line that holds two', () => {
    const pill = (date: string) => ({ type: 'dueDate', attrs: { date, label: date } });
    const next = setTodoDue(todo([{ type: 'text', text: 'Call' }, pill('2026-12-14'), { type: 'text', text: ' or ' }, pill('2026-12-15')]), 't1', null, undefined, TODAY);
    expect(line(next).map((n) => n.type)).toEqual(['text', 'text']);
  });

  it('takes the date off with null, and leaves other to-dos alone', () => {
    const once = setTodoDue(todo([{ type: 'text', text: 'Call Maya' }]), 't1', '2026-12-17', undefined, TODAY);
    expect(read(setTodoDue(once, 't1', null, undefined, TODAY))).toMatchObject({ text: 'Call Maya', date: null });
    expect(setTodoDue(once, 'other', null, undefined, TODAY)).toEqual(once);
  });
});

describe('setTodoState', () => {
  const makeDoc = () => ({ type: 'doc', content: [
    { type: 'taskList', content: [
      { type: 'taskItem', attrs: { id: 't1', checked: false, state: 'open' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] },
    ] } ] });

  it('sets state to doing and syncs checked to false', () => {
    const doc = makeDoc();
    const next = setTodoState(doc, 't1', 'doing', '2026-06-11');
    const attrs = next.content?.[0].content?.[0].attrs;
    expect(attrs?.state).toBe('doing');
    expect(attrs?.checked).toBe(false);
    // original untouched
    expect(doc.content?.[0].content?.[0].attrs?.state).toBe('open');
  });

  it('sets state to done and syncs checked to true', () => {
    const doc = makeDoc();
    const next = setTodoState(doc, 't1', 'done', '2026-06-11');
    const attrs = next.content?.[0].content?.[0].attrs;
    expect(attrs?.state).toBe('done');
    expect(attrs?.checked).toBe(true);
  });

  it('sets state to open and syncs checked to false', () => {
    const doc = makeDoc();
    const next = setTodoState(doc, 't1', 'open', '2026-06-11');
    const attrs = next.content?.[0].content?.[0].attrs;
    expect(attrs?.state).toBe('open');
    expect(attrs?.checked).toBe(false);
  });

  it('returns an equivalent doc when the id is absent', () => {
    const doc = makeDoc();
    expect(setTodoState(doc, 'nope', 'done', '2026-06-11')).toEqual(doc);
  });
});

describe('docPlainText', () => {
  it("puts each list item on its own line, so one item's last word and the next one's first stay apart", () => {
    const item = (t: string) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
    const doc = { type: 'doc', content: [{ type: 'bulletList', content: [item('Shipped the page'), item('Website relaunch')] }] };
    expect(docPlainText(doc)).toBe('Shipped the page\nWebsite relaunch');
  });

  it("reads a toggle's first line and the lines under it, so search and mentions find them while it is closed", () => {
    const para = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const doc = { type: 'doc', content: [{ type: 'toggle', content: [para('Why the move?'), para('Rent went up.')] }] };
    expect(docPlainText(doc)).toBe('Why the move?\nRent went up.');
  });

  it('joins text from paragraphs and includes wikilink labels', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'Hello ' },
          { type: 'wikilink', attrs: { targetId: 'o1', label: 'Dana' } },
        ] },
        { type: 'paragraph', content: [{ type: 'text', text: 'World' }] },
      ],
    };
    expect(docPlainText(doc)).toBe('Hello Dana\nWorld');
  });

  it('returns empty string for an empty doc', () => {
    expect(docPlainText({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe('');
  });

  it('reads a table row by row, its cells apart, so search sees separate words', () => {
    const cell = (type: string, ...lines: string[]) => ({ type, content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
    const doc = { type: 'doc', content: [{ type: 'table', content: [
      { type: 'tableRow', content: [cell('tableHeader', 'Name'), cell('tableHeader', 'Role')] },
      { type: 'tableRow', content: [cell('tableCell', 'Ada'), cell('tableCell', 'Lead', 'Engineer')] },
    ] }] };
    expect(docPlainText(doc)).toBe('Name | Role\nAda | Lead Engineer');
  });
});

describe('extractTodos', () => {
  it("a todo's text is its first line; notes and nested todos under it are not part of it", () => {
    const doc = { type: 'doc', content: [{ type: 'taskList', content: [
      { type: 'taskItem', attrs: { id: 'p', checked: false }, content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Confirm the knob' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Tom · Slack' }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 'c', checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'child' }] }] }] },
      ] },
    ] }] };
    expect(extractTodos(doc).map((t) => t.text)).toEqual(['Confirm the knob', 'child']);
  });

  it('returns one entry per taskItem with id, text and state', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'taskList', content: [
          { type: 'taskItem', attrs: { id: 't1', checked: true }, content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'done thing' }] } ] },
          { type: 'taskItem', attrs: { id: 't2', checked: false }, content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'open thing' }] } ] },
        ] },
        { type: 'paragraph', content: [{ type: 'text', text: 'not a task' }] },
      ],
    };
    expect(extractTodos(doc)).toEqual([
      { taskId: 't1', text: 'done thing', state: 'done', date: null, repeat: null, time: null },
      { taskId: 't2', text: 'open thing', state: 'open', date: null, repeat: null, time: null },
    ]);
  });

  it('maps legacy checked=true to state done', () => {
    const doc = { type: 'doc', content: [
      { type: 'taskList', content: [
        { type: 'taskItem', attrs: { id: 't1', checked: true }, content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'legacy done' }] } ] },
      ] } ] };
    const todos = extractTodos(doc);
    expect(todos[0].state).toBe('done');
  });

  it('maps legacy checked=false to state open', () => {
    const doc = { type: 'doc', content: [
      { type: 'taskList', content: [
        { type: 'taskItem', attrs: { id: 't1', checked: false }, content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'legacy open' }] } ] },
      ] } ] };
    const todos = extractTodos(doc);
    expect(todos[0].state).toBe('open');
  });

  it('prefers explicit state attr over checked', () => {
    const doc = { type: 'doc', content: [
      { type: 'taskList', content: [
        { type: 'taskItem', attrs: { id: 't1', checked: false, state: 'doing' }, content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'in progress' }] } ] },
      ] } ] };
    const todos = extractTodos(doc);
    expect(todos[0].state).toBe('doing');
  });

  it('returns [] when there are no tasks', () => {
    expect(extractTodos({ type: 'doc', content: [{ type: 'paragraph' }] })).toEqual([]);
  });

  it('extractTodos picks the first dueDate node inside the item', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'taskList', content: [
          { type: 'taskItem', attrs: { id: 't1', checked: false }, content: [
            { type: 'paragraph', content: [
              { type: 'text', text: 'buy milk' },
              { type: 'dueDate', attrs: { date: '2026-06-16', label: 'Jun 16' } },
            ] },
          ] },
        ] },
      ],
    };
    const todos = extractTodos(doc);
    expect(todos).toHaveLength(1);
    expect(todos[0].date).toBe('2026-06-16');
  });

  it('todo without dueDate has date null', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'taskList', content: [
          { type: 'taskItem', attrs: { id: 't2', checked: false }, content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'no date' }] },
          ] },
        ] },
      ],
    };
    const todos = extractTodos(doc);
    expect(todos[0].date).toBeNull();
  });

  it('malformed dueDate pill (missing date attr) yields null, not "null"', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'taskList', content: [
          { type: 'taskItem', attrs: { id: 't3', checked: false }, content: [
            { type: 'paragraph', content: [
              { type: 'text', text: 'broken pill ' },
              { type: 'dueDate', attrs: { date: null, label: 'broken' } },
            ] },
          ] },
        ] },
      ],
    };
    expect(extractTodos(doc)[0].date).toBeNull();
  });

  it('dueDate in nested child taskItem does NOT leak to the parent', () => {
    // Parent taskItem has no dueDate; child taskItem has one.
    // The parent's date should be null — walk stops at nested taskItem boundaries.
    const doc = {
      type: 'doc',
      content: [
        { type: 'taskList', content: [
          { type: 'taskItem', attrs: { id: 'parent', checked: false }, content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'parent task' }] },
            { type: 'taskList', content: [
              { type: 'taskItem', attrs: { id: 'child', checked: false }, content: [
                { type: 'paragraph', content: [
                  { type: 'text', text: 'child task' },
                  { type: 'dueDate', attrs: { date: '2026-07-01', label: 'Jul 1' } },
                ] },
              ] },
            ] },
          ] },
        ] },
      ],
    };
    const todos = extractTodos(doc);
    const parent = todos.find((t) => t.taskId === 'parent');
    const child = todos.find((t) => t.taskId === 'child');
    expect(parent?.date).toBeNull();
    expect(child?.date).toBe('2026-07-01');
  });
});

describe('backlinkSnippets', () => {
  it('returns one snippet per top-level block that cites the target', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'met ' },
          { type: 'wikilink', attrs: { targetId: 'o9', label: 'Dana' } },
          { type: 'text', text: ' today' },
        ] },
        { type: 'paragraph', content: [{ type: 'text', text: 'unrelated' }] },
        { type: 'paragraph', content: [
          { type: 'text', text: 'call ' },
          { type: 'wikilink', attrs: { targetId: 'o9', label: 'Dana' } },
          { type: 'text', text: ' back' },
        ] },
      ],
    };
    expect(backlinkSnippets(doc, 'o9')).toEqual(['met Dana today', 'call Dana back']);
  });

  it('returns an empty array when the target is not linked', () => {
    expect(backlinkSnippets({ type: 'doc', content: [{ type: 'paragraph' }] }, 'x')).toEqual([]);
  });
});

describe('backlinkSnippet', () => {
  it('returns the plain text of the block containing the first matching wikilink', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'unrelated' }] },
        { type: 'paragraph', content: [
          { type: 'text', text: 'met ' },
          { type: 'wikilink', attrs: { targetId: 'o9', label: 'Dana' } },
          { type: 'text', text: ' today' },
        ] },
      ],
    };
    expect(backlinkSnippet(doc, 'o9')).toBe('met Dana today');
  });

  it('returns empty string when the target is not linked', () => {
    expect(backlinkSnippet({ type: 'doc', content: [{ type: 'paragraph' }] }, 'x')).toBe('');
  });

  it('returns "[embedded object]" for a block whose only reference is an objectEmbed', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'unrelated' }] },
        { type: 'objectEmbed', attrs: { objectId: 'o42' } },
      ],
    };
    expect(backlinkSnippet(doc, 'o42')).toBe('[embedded object]');
  });
});

// ---------------------------------------------------------------------------
// promoteTodoToEmbed
// ---------------------------------------------------------------------------
describe('promoteTodoToEmbed', () => {
  // Helper builders
  const taskItem = (id: string, text: string, children?: ProseMirrorJSON): ProseMirrorJSON => ({
    type: 'taskItem',
    attrs: { id, checked: false, state: 'open' },
    content: [
      { type: 'paragraph', content: [{ type: 'text', text }] },
      ...(children ? [children] : []),
    ],
  });

  const taskList = (...items: ProseMirrorJSON[]): ProseMirrorJSON => ({
    type: 'taskList',
    content: items,
  });

  const embed = (objectId: string): ProseMirrorJSON => ({
    type: 'objectEmbed',
    attrs: { objectId },
  });

  // 1 — lone item
  it('replaces a lone todo: taskList with one item becomes an objectEmbed block', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        taskList(taskItem('t1', 'Buy milk')),
        { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
      ],
    };
    const result = promoteTodoToEmbed(doc, 't1', 'obj-1');
    expect(result).not.toBeNull();
    expect(result!.content?.map((n) => n.type)).toEqual(['paragraph', 'objectEmbed', 'paragraph']);
    expect(result!.content?.[1]).toEqual(embed('obj-1'));
  });

  // 2 — middle item splits list
  it('splits the list around a middle todo: [before-items], embed, [after-items]', () => {
    const doc = {
      type: 'doc',
      content: [
        taskList(
          taskItem('a', 'Alpha'),
          taskItem('t1', 'Middle'),
          taskItem('b', 'Beta'),
        ),
      ],
    };
    const result = promoteTodoToEmbed(doc, 't1', 'obj-2');
    expect(result).not.toBeNull();
    const types = result!.content?.map((n) => n.type);
    expect(types).toEqual(['taskList', 'objectEmbed', 'taskList']);
    // before list has only 'a'
    expect(result!.content?.[0].content?.length).toBe(1);
    expect(result!.content?.[0].content?.[0].attrs?.id).toBe('a');
    // embed
    expect(result!.content?.[1]).toEqual(embed('obj-2'));
    // after list has only 'b'
    expect(result!.content?.[2].content?.length).toBe(1);
    expect(result!.content?.[2].content?.[0].attrs?.id).toBe('b');
  });

  // 3a — first item keeps single remaining list on the right side
  it('first item: no before-list, remaining items stay in a single list after the embed', () => {
    const doc = {
      type: 'doc',
      content: [
        taskList(
          taskItem('t1', 'First'),
          taskItem('r1', 'Remaining'),
        ),
      ],
    };
    const result = promoteTodoToEmbed(doc, 't1', 'obj-3a');
    expect(result).not.toBeNull();
    const types = result!.content?.map((n) => n.type);
    expect(types).toEqual(['objectEmbed', 'taskList']);
    expect(result!.content?.[1].content?.length).toBe(1);
    expect(result!.content?.[1].content?.[0].attrs?.id).toBe('r1');
  });

  // 3b — last item keeps single remaining list on the left side
  it('last item: single remaining list before the embed, no after-list', () => {
    const doc = {
      type: 'doc',
      content: [
        taskList(
          taskItem('r1', 'Remaining'),
          taskItem('t1', 'Last'),
        ),
      ],
    };
    const result = promoteTodoToEmbed(doc, 't1', 'obj-3b');
    expect(result).not.toBeNull();
    const types = result!.content?.map((n) => n.type);
    expect(types).toEqual(['taskList', 'objectEmbed']);
    expect(result!.content?.[0].content?.length).toBe(1);
    expect(result!.content?.[0].content?.[0].attrs?.id).toBe('r1');
  });

  // 4 — nested child taskList is lifted after the embed
  it('nested child todos of the promoted item are lifted as their own taskList after the embed', () => {
    const childList = taskList(
      taskItem('c1', 'Sub-task A'),
      taskItem('c2', 'Sub-task B'),
    );
    const doc = {
      type: 'doc',
      content: [
        taskList(taskItem('t1', 'Parent', childList)),
      ],
    };
    const result = promoteTodoToEmbed(doc, 't1', 'obj-4');
    expect(result).not.toBeNull();
    const types = result!.content?.map((n) => n.type);
    // lone item → taskList gone, but child taskList is lifted: [embed, taskList]
    expect(types).toEqual(['objectEmbed', 'taskList']);
    expect(result!.content?.[0]).toEqual(embed('obj-4'));
    const liftedList = result!.content?.[1];
    expect(liftedList?.type).toBe('taskList');
    expect(liftedList?.content?.map((n) => n.attrs?.id)).toEqual(['c1', 'c2']);
  });

  // 5 — taskId not found → null
  it('returns null when taskId is not found anywhere in the doc', () => {
    const doc = {
      type: 'doc',
      content: [
        taskList(taskItem('t1', 'Something')),
      ],
    };
    expect(promoteTodoToEmbed(doc, 'nonexistent', 'obj-5')).toBeNull();
  });

  // 6 — immutability: original doc is not mutated
  it('does not mutate the original doc (immutable transform)', () => {
    const doc = {
      type: 'doc',
      content: [
        taskList(taskItem('t1', 'Task')),
      ],
    };
    const originalContent = JSON.stringify(doc);
    promoteTodoToEmbed(doc, 't1', 'obj-6');
    expect(JSON.stringify(doc)).toBe(originalContent);
  });

  // 7 — taskItem nested deep inside another block is found and hoisted correctly
  it('finds a taskItem nested inside a blockquote and hoists the embed to the blockquote level', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [
            taskList(taskItem('t1', 'Deep todo')),
          ],
        },
      ],
    };
    const result = promoteTodoToEmbed(doc, 't1', 'obj-7');
    expect(result).not.toBeNull();
    // The objectEmbed is hoisted inside blockquote.content, replacing the taskList
    const blockquote = result!.content?.[0];
    expect(blockquote?.type).toBe('blockquote');
    expect(blockquote?.content?.map((n) => n.type)).toEqual(['objectEmbed']);
    expect(blockquote?.content?.[0]).toEqual(embed('obj-7'));
  });
});

function blk(p: Partial<Block>): Block {
  return {
    id: p.id ?? 'b', objectId: 'o', parentBlockId: p.parentBlockId ?? null,
    position: p.position ?? 1, type: p.type ?? 'paragraph',
    content: p.content ?? { doc: { type: 'doc', content: [{ type: 'paragraph' }] } },
    createdAt: '', updatedAt: '',
  };
}
const para = (t: string) => ({ doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] } });

describe('blocksToDoc — leaf types', () => {
  it('maps paragraph, heading, quote, code, divider, queryEmbed', () => {
    const blocks: Block[] = [
      blk({ id: '1', position: 1, type: 'paragraph', content: para('hi') }),
      blk({ id: '2', position: 2, type: 'heading', content: { ...para('Title'), attrs: { level: 2 } } }),
      blk({ id: '3', position: 3, type: 'quote', content: para('wise') }),
      blk({ id: '4', position: 4, type: 'code', content: { ...para('x=1'), attrs: { language: 'py' } } }),
      blk({ id: '5', position: 5, type: 'divider', content: { doc: { type: 'doc', content: [] } } }),
      blk({ id: '6', position: 6, type: 'queryEmbed', content: { doc: { type: 'doc', content: [] }, attrs: { queryId: 'q1' } } }),
    ];
    const doc = blocksToDoc(blocks);
    expect(doc.content?.map((n) => n.type)).toEqual([
      'paragraph', 'heading', 'blockquote', 'codeBlock', 'horizontalRule', 'queryEmbed',
    ]);
    expect(doc.content?.[1].attrs?.level).toBe(2);
    expect(doc.content?.[3].attrs?.language).toBe('py');
    expect(doc.content?.[5].attrs?.queryId).toBe('q1');
  });

  it('returns an empty paragraph doc for no blocks', () => {
    expect(blocksToDoc([])).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});

describe('blocksToDoc — lists & todos', () => {
  it('merges consecutive bullets into one bulletList of listItems', () => {
    const blocks: Block[] = [
      blk({ id: '1', position: 1, type: 'bullet', content: para('a') }),
      blk({ id: '2', position: 2, type: 'bullet', content: para('b') }),
      blk({ id: '3', position: 3, type: 'paragraph', content: para('c') }),
    ];
    const doc = blocksToDoc(blocks);
    expect(doc.content?.map((n) => n.type)).toEqual(['bulletList', 'paragraph']);
    expect(doc.content?.[0].content?.length).toBe(2); // two listItems
    expect(doc.content?.[0].content?.[0].type).toBe('listItem');
  });

  it('merges consecutive todos into a taskList; each taskItem gets checked + an id', () => {
    const blocks: Block[] = [
      blk({ id: '1', position: 1, type: 'todo', content: { ...para('x'), attrs: { checked: true } } }),
      blk({ id: '2', position: 2, type: 'todo', content: { ...para('y'), attrs: { checked: false } } }),
    ];
    const doc = blocksToDoc(blocks);
    expect(doc.content?.length).toBe(1);
    expect(doc.content?.[0].type).toBe('taskList');
    const items = doc.content?.[0].content ?? [];
    expect(items.map((i) => i.attrs?.checked)).toEqual([true, false]);
    expect(items.every((i) => typeof i.attrs?.id === 'string' && i.attrs.id.length > 0)).toBe(true);
  });

  it('nests child bullets under their parent listItem', () => {
    const blocks: Block[] = [
      blk({ id: 'p', position: 1, type: 'bullet', content: para('parent') }),
      blk({ id: 'c', position: 1, parentBlockId: 'p', type: 'bullet', content: para('child') }),
    ];
    const doc = blocksToDoc(blocks);
    const parentItem = doc.content?.[0].content?.[0];
    // listItem holds a paragraph then a nested bulletList
    expect(parentItem?.content?.map((n) => n.type)).toEqual(['paragraph', 'bulletList']);
  });
});

describe('dedupeTodoIds', () => {
  const item = (id: string | null, text: string) => ({
    type: 'taskItem',
    attrs: { ...(id === null ? {} : { id }), checked: false, state: 'open' },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const docOf = (...items: ProseMirrorJSON[]): ProseMirrorJSON => ({
    type: 'doc',
    content: [{ type: 'taskList', content: items }],
  });

  it('returns null when all ids are unique', () => {
    expect(dedupeTodoIds(docOf(item('a', 'x'), item('b', 'y')), new Set())).toBeNull();
  });

  it('re-stamps the second occurrence of a duplicated id, keeps the first', () => {
    const next = dedupeTodoIds(docOf(item('dup', 'first'), item('dup', 'second')), new Set());
    expect(next).not.toBeNull();
    const items = next!.content![0].content!;
    expect(items[0].attrs?.id).toBe('dup');
    expect(items[1].attrs?.id).not.toBe('dup');
    expect(typeof items[1].attrs?.id).toBe('string');
    expect((items[1].attrs?.id as string).length).toBeGreaterThan(0);
  });

  it('stamps a missing id', () => {
    const next = dedupeTodoIds(docOf(item(null, 'no id')), new Set());
    expect(next).not.toBeNull();
    const id = next!.content![0].content![0].attrs?.id;
    expect(typeof id).toBe('string');
    expect((id as string).length).toBeGreaterThan(0);
  });

  it('dedupes across docs via the shared seen set (cross-doc paste)', () => {
    const seen = new Set<string>();
    expect(dedupeTodoIds(docOf(item('shared', 'a')), seen)).toBeNull();
    const next = dedupeTodoIds(docOf(item('shared', 'pasted')), seen);
    expect(next).not.toBeNull();
    expect(next!.content![0].content![0].attrs?.id).not.toBe('shared');
  });

  it('reaches nested taskItems and leaves other content untouched', () => {
    const nested: ProseMirrorJSON = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'intro' }] },
        {
          type: 'taskList',
          content: [
            {
              ...item('dup', 'parent'),
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'parent' }] },
                { type: 'taskList', content: [item('dup', 'child')] },
              ],
            },
          ],
        },
      ],
    };
    const next = dedupeTodoIds(nested, new Set());
    expect(next).not.toBeNull();
    expect(next!.content![0]).toEqual(nested.content![0]); // paragraph untouched
    const parent = next!.content![1].content![0];
    const child = parent.content![1].content![0];
    expect(parent.attrs?.id).toBe('dup');
    expect(child.attrs?.id).not.toBe('dup');
  });
});

describe('backlinkMentions', () => {
  const link = { type: 'wikilink', attrs: { targetId: 'o9', label: 'Dana' } };
  const heading = (text: string) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });

  it('pairs each citing block with the nearest heading above it', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'hi ' }, link] },
        heading('Focus'),
        { type: 'paragraph', content: [{ type: 'text', text: 'call ' }, link] },
        heading('End of day'),
        { type: 'paragraph', content: [{ type: 'text', text: 'thank ' }, link] },
      ],
    };
    expect(backlinkMentions(doc, 'o9')).toEqual([
      { text: 'hi Dana', section: null },
      { text: 'call Dana', section: 'Focus' },
      { text: 'thank Dana', section: 'End of day' },
    ]);
  });

  it('uses the heading itself when the link sits in a heading', () => {
    const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'With ' }, link] }] };
    expect(backlinkMentions(doc, 'o9')).toEqual([{ text: 'With Dana', section: null }]);
  });
});

describe('docPlainText: media blocks', () => {
  const doc = (...content: unknown[]) => ({ type: 'doc', content }) as never;
  it('indexes an image / audio note by its name and description', () => {
    expect(docPlainText(doc({ type: 'image', attrs: { attachmentId: 'a', title: 'Whiteboard', caption: 'Q3 plan' } }))).toBe('Whiteboard Q3 plan');
    expect(docPlainText(doc({ type: 'audioNote', attrs: { attachmentId: 'b', title: 'Standup', caption: null } }))).toBe('Standup');
  });
  it('counts an unnamed saved file as content, an empty placeholder as nothing', () => {
    expect(docPlainText(doc({ type: 'image', attrs: { attachmentId: 'a' } }))).toBe('[image]');
    expect(docPlainText(doc({ type: 'audioNote', attrs: { attachmentId: 'b' } }))).toBe('[audio note]');
    expect(docPlainText(doc({ type: 'image', attrs: { attachmentId: null } }))).toBe('');
  });

  it('the transcript and summary of a recording count as the note\'s text', () => {
    const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const doc = { type: 'doc', content: [{ type: 'meetingRecording', attrs: { summary: 'The release moves to Friday.', moments: [{ at: '00:10', title: 'Release', line: 'Moved to Friday.' }] }, content: [p('10:00 You: Hi.'), p('10:01 Others: Here we are.')] }] };
    const text = docPlainText(doc);
    expect(text).toContain('The release moves to Friday.');
    expect(text).toContain('Release Moved to Friday.');
    expect(text).toContain('10:00 You: Hi. 10:01 Others: Here we are.');
  });
});

describe('extractDatedLines', () => {
  const due = (date: string) => ({ type: 'dueDate', attrs: { date, label: 'Tomorrow' } });
  const para = (...content: ProseMirrorJSON[]) => ({ type: 'paragraph', content });
  const text = (t: string) => ({ type: 'text', text: t });

  it('finds every line holding a date — plain text, list items, headings — but not to-dos', () => {
    const doc: ProseMirrorJSON = {
      type: 'doc',
      content: [
        para(text('x '), due('2026-10-22'), text(' ')),
        { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('Vega+/Orion '), due('2026-10-23'))] }] },
        { type: 'heading', attrs: { level: 2 }, content: [text('Release '), due('2026-10-24')] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 't1' }, content: [para(text('a todo '), due('2026-10-22'))] }] },
        para(text('no date')),
      ],
    };
    expect(extractDatedLines(doc)).toEqual([
      { text: 'x', date: '2026-10-22' },
      { text: 'Vega+/Orion', date: '2026-10-23' },
      { text: 'Release', date: '2026-10-24' },
    ]);
  });

  it('skips a line whose pill has no date', () => {
    expect(extractDatedLines({ type: 'doc', content: [para(text('x '), { type: 'dueDate', attrs: {} })] })).toEqual([]);
  });
});
