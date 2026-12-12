import { describe, expect, it } from 'vitest';
import type { TaskItem } from '../tasks/types';
import { blocksByDay, DAY_MINUTES, dayWords, freeMinutes, eventSpan, fitDuration, fitStart, layOut, lengthText, minuteAt, nextFreeStart, nudged, snap, stretched } from './grid';

const task = (over: Partial<TaskItem>): TaskItem => ({
  taskId: 't', objectId: 'o', text: 'Write', state: 'open', date: '2026-12-10', time: '09:00', kind: 'todo', sourceTitle: 'Notes', sourceTypeId: 'page', ...over,
});

describe('drag and resize math', () => {
  it('snaps to 15 minutes', () => {
    expect([0, 7, 8, 22, 23, 599].map(snap)).toEqual([0, 0, 15, 15, 30, 600]);
  });

  it('turns a pointer height into a minute of the day', () => {
    expect(minuteAt(0, 1152)).toBe(0);
    expect(minuteAt(576, 1152)).toBe(720);
    expect(minuteAt(1152, 1152)).toBe(DAY_MINUTES);
    expect(minuteAt(10, 0)).toBe(0);
  });

  it('keeps a moved block inside its day', () => {
    expect(fitStart(-40, 30)).toBe(0);
    expect(fitStart(1430, 30)).toBe(1410);
    expect(fitStart(547, 60)).toBe(540);
  });

  it('keeps a resized block at least 15 minutes and before midnight', () => {
    expect(fitDuration(540, 5)).toBe(15);
    expect(fitDuration(540, 52)).toBe(45);
    expect(fitDuration(1380, 120)).toBe(60);
  });

  it('nudges and stretches a slot by arrow steps', () => {
    const slot = { day: '2026-12-10', start: 540, duration: 30 };
    expect(nudged(slot, 15)).toEqual({ ...slot, start: 555 });
    expect(nudged(slot, -600)).toEqual({ ...slot, start: 0 });
    expect(nudged(slot, 0, () => '2026-12-11')).toEqual({ ...slot, day: '2026-12-11' });
    expect(stretched(slot, 15)).toEqual({ ...slot, duration: 45 });
    expect(stretched(slot, -30)).toEqual({ ...slot, duration: 15 });
  });
});

describe('blocksByDay', () => {
  it('places timed to-dos on their day with their length, 30 minutes without one', () => {
    const byDay = blocksByDay([
      task({ taskId: 'a', duration: 90 }),
      task({ taskId: 'b', time: '14:00' }),
      task({ taskId: 'c', time: null }),
      task({ taskId: 'd', date: '2026-12-11' }),
      task({ taskId: 'e', kind: 'object' }),
      task({ taskId: 'f', time: '23:30', duration: 120 }),
    ], ['2026-12-10']);
    expect(byDay.get('2026-12-10')!.map((b) => [b.task.taskId, b.start, b.duration])).toEqual([['a', 540, 90], ['b', 840, 30], ['f', 1410, 30]]);
  });
});

describe('eventSpan', () => {
  const at = (day: string, h: number, m = 0) => { const [y, mo, d] = day.split('-').map(Number); return new Date(y, mo - 1, d, h, m).toISOString(); };

  it('gives a timed event its minutes on the day, cut at midnight', () => {
    expect(eventSpan({ start: at('2026-12-10', 10), end: at('2026-12-10', 10, 30), allDay: false }, '2026-12-10')).toEqual({ start: 600, end: 630 });
    expect(eventSpan({ start: at('2026-12-09', 23), end: at('2026-12-10', 1), allDay: false }, '2026-12-10')).toEqual({ start: 0, end: 60 });
    expect(eventSpan({ start: at('2026-12-11', 9), end: at('2026-12-11', 10), allDay: false }, '2026-12-10')).toBeNull();
    expect(eventSpan({ start: '2026-12-10', end: '2026-12-11', allDay: true }, '2026-12-10')).toBeNull();
  });
});

describe('layOut', () => {
  it('puts overlapping items side by side and a lone one across the column', () => {
    const out = layOut([
      { id: 'a', start: 540, end: 600 },
      { id: 'b', start: 570, end: 630 },
      { id: 'c', start: 600, end: 660 },
      { id: 'd', start: 720, end: 750 },
    ]);
    const by = Object.fromEntries(out.map((o) => [o.id, [o.lane, o.lanes]]));
    expect(by).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
  });

  it('gives a zero-length item room, so it does not hide under the next', () => {
    const out = layOut([{ id: 'a', start: 540, end: 540 }, { id: 'b', start: 545, end: 600 }]);
    expect(out.map((o) => o.lanes)).toEqual([2, 2]);
  });
});

describe('nextFreeStart', () => {
  const busy = [{ start: 540, end: 600 }, { start: 615, end: 660 }, { start: 660, end: 720 }];

  it('finds the first gap long enough, from a time rounded up to 15 minutes', () => {
    expect(nextFreeStart(busy, 30, 530)).toBe(720);
    expect(nextFreeStart(busy, 15, 530)).toBe(600);
    expect(nextFreeStart(busy, 30, 480)).toBe(480);
    expect(nextFreeStart([], 30, 487)).toBe(495);
  });

  it('says there is none when the day is over', () => {
    expect(nextFreeStart([], 60, 1400)).toBeNull();
    expect(nextFreeStart([{ start: 0, end: DAY_MINUTES }], 15, 0)).toBeNull();
  });
});

describe('lengthText', () => {
  it('reads minutes and hours', () => {
    expect([15, 60, 90, 135].map(lengthText)).toEqual(['15 min', '1 h', '1 h 30 min', '2 h 15 min']);
  });
});

describe('dayWords', () => {
  it('says today, tomorrow and yesterday, else the date', () => {
    expect(['2026-12-10', '2026-12-11', '2026-12-09', '2026-12-14'].map((d) => dayWords(d, '2026-12-10'))).toEqual(['Today', 'Tomorrow', 'Yesterday', 'Mon, Dec 14']);
  });
});

describe('freeMinutes', () => {
  it('counts what no meeting or block covers, overlaps once', () => {
    expect(freeMinutes([], 540, 1080)).toBe(540);
    expect(freeMinutes([{ start: 600, end: 660 }, { start: 630, end: 690 }, { start: 1050, end: 1200 }], 540, 1080)).toBe(540 - 90 - 30);
    expect(freeMinutes([{ start: 480, end: 570 }], 540, 1080)).toBe(510);
    expect(freeMinutes([{ start: 600, end: 660 }], 1100, 1080)).toBe(0);
  });
});
