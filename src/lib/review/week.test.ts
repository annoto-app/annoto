import { describe, expect, it } from 'vitest';
import type { AnnotoObject } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { reviewableWeek, reviewNotes, reviewTasks, weekDays, weekInstants, weekOf, weekSentence, weekTitle } from './week';

const MONDAY = '2026-11-30';

const task = (text: string, date: string | null, state: TaskItem['state'] = 'open', extra: Partial<TaskItem> = {}): TaskItem => ({
  taskId: `${text}@${date}`, objectId: 'n1', text, state, date, kind: 'todo', sourceTitle: 'Note', sourceTypeId: 'page', ...extra,
});

/** A local time on a day, as stored (ISO, UTC). */
const at = (day: string, h = 12): string => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, h).toISOString();
};
const obj = (id: string, createdDay: string, updatedDay = createdDay, extra: Partial<AnnotoObject> = {}): AnnotoObject => ({
  id, typeId: 'page', title: id, properties: null, inbox: false, createdAt: at(createdDay), updatedAt: at(updatedDay), ...extra,
});

describe('weeks', () => {
  it('are named by their Monday, whatever day is given', () => {
    expect(weekOf('2026-11-30', 1)).toBe(MONDAY);
    expect(weekOf('2026-12-03', 1)).toBe(MONDAY);
    expect(weekOf('2026-12-06', 1)).toBe(MONDAY); // Sunday ends the week
    expect(weekOf('2026-12-07', 1)).toBe('2026-12-07');
    expect(weekOf('2027-01-01', 1)).toBe('2026-12-28'); // across the year
  });

  it('that start on a Sunday go by the Monday after it, so a week keeps its name when the setting changes', () => {
    expect(weekOf('2026-11-29', 0)).toBe(MONDAY);
    expect(weekOf('2026-12-05', 0)).toBe(MONDAY);
    expect(weekOf('2026-12-06', 0)).toBe('2026-12-07');
    expect(weekOf(MONDAY, 0)).toBe(weekOf(MONDAY, 1));
    expect(weekTitle('2026-11-29').week).toBe('Week 49');
    expect(weekTitle('2026-11-29').range.replace(/\s/g, ' ')).toBe('Nov 29 – Dec 5, 2026');
  });

  it('list seven days and read as the ISO week the Daily shows', () => {
    expect(weekDays(MONDAY)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    const plain = (s: string) => s.replace(/\s/g, ' ');
    expect(weekTitle(MONDAY).week).toBe('Week 49');
    expect(plain(weekTitle(MONDAY).range)).toBe('Nov 30 – Dec 6, 2026');
    expect(plain(weekTitle('2026-12-28').range)).toBe('Dec 28, 2026 – Jan 3, 2027');
  });

  it('are offered on the Home this week on a Friday and last week on a Monday, never on other days', () => {
    expect(reviewableWeek('2026-12-04')).toBe(MONDAY);
    expect(reviewableWeek('2026-12-07')).toBe(MONDAY);
    expect(reviewableWeek('2026-12-05')).toBeNull();
    expect(reviewableWeek('2026-12-02')).toBeNull();
  });

  it('read as one sentence, leaving out what is zero', () => {
    expect(weekSentence({ done: 9, overdue: 2, meetings: 4, people: 3, created: 5 })).toBe('9 to-dos done, 2 overdue, 4 meetings with 3 people and 5 new notes.');
    expect(weekSentence({ done: 1, overdue: 0, meetings: 1, people: 0, created: 0 })).toBe('1 to-do done and 1 meeting.');
    expect(weekSentence({ done: 0, overdue: 0, meetings: 0, people: 0, created: 1 })).toBe('1 new note.');
    expect(weekSentence({ done: 0, overdue: 0, meetings: 0, people: 0, created: 0 })).toBe('A quiet week: nothing dated, met or written.');
  });

  it('run from local midnight to local midnight as instants', () => {
    const { from, to } = weekInstants(MONDAY);
    expect(new Date(from).getDate()).toBe(30);
    expect(new Date(from).getHours()).toBe(0);
    expect(new Date(to).getDate()).toBe(7);
    expect(Date.parse(to) - Date.parse(from)).toBeGreaterThanOrEqual(7 * 24 * 3_600_000 - 3_600_000); // a clock change can take an hour
  });
});

describe('the week’s to-dos', () => {
  it('sort what is dated in the week into done, overdue (before today) and still open; undated and other weeks stay out', () => {
    const tasks = [
      task('Send the report', '2026-12-01', 'done'),
      task('Book the venue', '2026-12-02'),
      task('Draft the email', '2026-12-03', 'doing'),
      task('Order seeds', '2026-12-05'),
      task('Fix the fence', '2026-12-06'),
      task('Undated', null, 'done'),
      task('Last week', '2026-11-29', 'done'),
      task('Next week', '2026-12-07'),
    ];
    const review = reviewTasks(tasks, MONDAY, '2026-12-04');
    expect(review.done.map((d) => d.task.text)).toEqual(['Send the report']);
    expect(review.overdue.map((t) => t.text)).toEqual(['Book the venue', 'Draft the email']);
    expect(review.open.map((t) => t.text)).toEqual(['Order seeds', 'Fix the fence']);
  });

  it('count a repeating to-do ticked on several days once, with how many times; its next one counts once as open', () => {
    const tasks = [
      task('Water the plants', '2026-12-03', 'done'),
      task('Water the plants', '2026-11-30', 'done'),
      task('Water the plants', '2026-12-01', 'done'),
      task('Water the plants', '2026-12-04', 'open', { repeat: 'FREQ=DAILY' }),
      task('Water the plants', '2026-12-02', 'done', { objectId: 'other' }), // a to-do of the same name elsewhere
    ];
    const review = reviewTasks(tasks, MONDAY, '2026-12-04');
    expect(review.done.map((d) => [d.task.objectId, d.times, d.task.date])).toEqual([['n1', 3, '2026-12-03'], ['other', 1, '2026-12-02']]);
    expect(review.open).toHaveLength(1);
    expect(review.overdue).toHaveLength(0);
  });

  it('of a past week leaves nothing still open: what was not done is overdue', () => {
    const review = reviewTasks([task('Book the venue', '2026-12-02')], MONDAY, '2026-12-10');
    expect(review.overdue).toHaveLength(1);
    expect(review.open).toHaveLength(0);
  });
});

describe('the week’s notes', () => {
  const none = () => false;

  it('list the notes made in the week, newest first, without the skipped ones', () => {
    const objects = [
      obj('monday', '2026-11-30'),
      obj('thursday', '2026-12-03'),
      obj('before', '2026-11-29'),
      obj('after', '2026-12-07'),
      obj('daily', '2026-12-01', '2026-12-01', { typeId: 'daily' }),
    ];
    const { created } = reviewNotes(objects, [], MONDAY, (o) => o.typeId === 'daily');
    expect(created.map((o) => o.id)).toEqual(['thursday', 'monday']);
  });

  it('rank older notes edited in the week by the days they were edited on, from the kept saves and the last edit', () => {
    const objects = [
      obj('three-days', '2026-10-01', '2026-12-04'),
      obj('one-day', '2026-10-01', '2026-12-02'),
      obj('untouched', '2026-10-01', '2026-11-20'),
      obj('new', '2026-12-01', '2026-12-04'),
    ];
    const saves = [
      { objectId: 'three-days', at: at('2026-11-30', 9) },
      { objectId: 'three-days', at: at('2026-11-30', 17) }, // same day: counts once
      { objectId: 'three-days', at: at('2026-12-02') },
      { objectId: 'untouched', at: at('2026-11-27') }, // before the week
    ];
    const { edited } = reviewNotes(objects, saves, MONDAY, none);
    expect(edited.map((n) => [n.object.id, n.days])).toEqual([['three-days', 3], ['one-day', 1]]);
    expect(edited[0].lastAt).toBe(at('2026-12-04'));
  });
});
