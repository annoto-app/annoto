import { describe, it, expect } from 'vitest';
import { formatRule } from '../../lib/tasks/repeat';
import { parseTodoLine } from './todoLine';

const TODAY = '2026-12-16'; // a Wednesday

describe('parseTodoLine', () => {
  it.each([
    ['Buy milk', 'Buy milk', null, null],
    ['Call Maya !tomorrow', 'Call Maya', '2026-12-17', null],
    ['Call Maya !tomorrow 9am', 'Call Maya', '2026-12-17', '09:00'],
    ['Call Maya !friday at 9', 'Call Maya', '2026-12-18', '09:00'],
    ['Call Maya !15:30', 'Call Maya', TODAY, '15:30'],
    ['Call Maya !tom', 'Call Maya', '2026-12-17', null],
    ['  Call Maya   !today ', 'Call Maya', TODAY, null],
  ])('%s', (line, text, date, time) => {
    expect(parseTodoLine(line, TODAY)).toEqual({ text, date, time, rule: null });
  });

  it('reads a repeat, from its first day', () => {
    const out = parseTodoLine('Water the plants !every monday 8am', TODAY);
    expect(out).toMatchObject({ text: 'Water the plants', date: '2026-12-21', time: '08:00' });
    expect(formatRule(out.rule!)).toBe('FREQ=WEEKLY;BYDAY=MO');
  });

  it('keeps a ! that is no date in the text', () => {
    for (const line of ['Say hi! to Maya', 'Ship it !important', '!tomorrow', 'Done !']) {
      expect(parseTodoLine(line, TODAY)).toEqual({ text: line, date: null, time: null, rule: null });
    }
  });
});
