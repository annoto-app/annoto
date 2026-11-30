import { describe, it, expect } from 'vitest';
import {
  checklistProgress, parseOptions, updateOption, removeOption, editLine, insertLine,
  clampGoal, pipValue, normalizeUrl, hostOf, asBlockIcon, asBlockColor,
} from './blockModel';

const item = (state: string) => ({ type: 'taskItem', attrs: { state }, content: [{ type: 'paragraph' }] });

describe('checklistProgress', () => {
  it('counts done over all todos, nested included', () => {
    const node = { type: 'checklist', content: [{ type: 'taskList', content: [
      item('done'), item('doing'),
      { ...item('open'), content: [{ type: 'paragraph' }, { type: 'taskList', content: [item('done')] }] },
    ] }] };
    expect(checklistProgress(node)).toEqual({ done: 2, total: 4 });
  });
});

describe('decision options', () => {
  const opts = parseOptions([{ id: 'a', title: 'A', pros: ['p'], cons: [] }, { title: 'B' }, null, 'junk']);
  it('parses leniently and fills missing ids/lists', () => {
    expect(opts).toEqual([
      { id: 'a', title: 'A', pros: ['p'], cons: [] },
      { id: 'opt-1', title: 'B', pros: [], cons: [] },
    ]);
  });
  it('edits immutably', () => {
    expect(updateOption(opts, 'a', { title: 'A2' })[0].title).toBe('A2');
    expect(opts[0].title).toBe('A');
    expect(removeOption(opts, 'a').map((o) => o.id)).toEqual(['opt-1']);
    expect(editLine(['x', 'y'], 0, null)).toEqual(['y']);
    expect(editLine(['x', 'y'], 1, 'z')).toEqual(['x', 'z']);
    expect(insertLine(['x', 'y'], 0)).toEqual(['x', '', 'y']);
  });
});

describe('tracker', () => {
  it('clamps the goal and steps pips back when re-tapping the last one', () => {
    expect(clampGoal(0)).toBe(1);
    expect(clampGoal(99)).toBe(24);
    expect(pipValue(3, 4)).toBe(5);
    expect(pipValue(3, 2)).toBe(2);
  });
});

describe('link preview', () => {
  it('normalises bare domains and rejects non-web schemes', () => {
    expect(normalizeUrl('inkandswitch.com/local-first')).toBe('https://inkandswitch.com/local-first');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('  ')).toBeNull();
    expect(hostOf('https://www.calmtech.institute/x')).toBe('calmtech.institute');
  });
});

describe('icon / color guards', () => {
  it('fall back on unknown values', () => {
    expect(asBlockIcon('nope', 'list')).toBe('list');
    expect(asBlockColor('teal', 'blue')).toBe('teal');
  });
});
