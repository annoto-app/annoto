import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { TaskItem } from '../tasks/types';
import { createReminderScheduler } from './scheduler';
import { noteFor, remindersOf, type Reminder, type ReminderNote } from './schedule';

const TODAY = '2026-12-05';
const at = (time: string, date = TODAY): number => new Date(`${date}T${time}:00`).getTime();

function task(over: Partial<TaskItem>): TaskItem {
  return {
    taskId: 't1', objectId: 'o1', text: 'Call the dentist', state: 'open', date: TODAY, time: '09:00',
    kind: 'todo', sourceTitle: 'Errands', sourceTypeId: 'page', ...over,
  };
}

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(seed));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as Storage;
}

describe('remindersOf', () => {
  it('takes the open to-dos with a date and a time, soonest first', () => {
    const list = remindersOf([
      task({ taskId: 'late', time: '18:00' }),
      task({ taskId: 'early', time: '08:15' }),
      task({ taskId: 'done', state: 'done' }),
      task({ taskId: 'untimed', time: null }),
      task({ taskId: 'undated', date: null }),
      task({ taskId: 'obj:x', kind: 'object' }),
    ], [], TODAY);
    expect(list.map((r) => r.taskId)).toEqual(['early', 'late']);
    expect(list[0]).toEqual(expect.objectContaining({ at: at('08:15'), key: 'early@2026-12-05T08:15' }));
  });

  it('a snooze reminds again while its to-do is open', () => {
    const snoozes = [{ taskId: 't1', at: at('09:10') }, { taskId: 'gone', at: at('09:20') }];
    expect(remindersOf([task({})], snoozes, TODAY).map((r) => r.at)).toEqual([at('09:00'), at('09:10')]);
  });
});

describe('noteFor', () => {
  const [one, two, three, four] = ['A', 'B', 'C', 'D'].map((text, i) => remindersOf([task({ taskId: text, text, time: `09:0${i}` })], [], TODAY)[0]);

  it('one to-do: its words, when and where, and its ids for the click', () => {
    expect(noteFor([one], false)).toEqual(expect.objectContaining({ title: 'A', taskId: 'A', objectId: 'o1' }));
    expect(noteFor([one], false).body).toMatch(/^Today 9.00 AM · Errands$|^Today 09.00 · Errands$/);
  });

  it('several: one summary, without ids, naming the first three', () => {
    const note = noteFor([one, two, three, four], true);
    expect(note).toEqual(expect.objectContaining({ title: '4 reminders you missed', body: 'A, B, C and 1 more' }));
    expect(note.taskId).toBeUndefined();
    expect(noteFor([one, two], false).title).toBe('2 reminders');
  });
});

describe('createReminderScheduler', () => {
  let now: number;
  let sent: ReminderNote[];
  const make = (storage = memoryStorage(), enabled = true) =>
    createReminderScheduler({ notify: (n) => sent.push(n), storage, now: () => now, today: () => TODAY, enabled });

  beforeEach(() => {
    vi.useFakeTimers();
    now = at('08:00');
    vi.setSystemTime(now);
    sent = [];
  });
  afterEach(() => vi.useRealTimers());

  const advanceTo = (time: string) => {
    const ms = at(time) - now;
    now = at(time);
    vi.advanceTimersByTime(ms);
  };

  it('tells a to-do at its time, once, with one timer and no look at the notes', () => {
    const s = make();
    s.setTasks([task({})]);
    advanceTo('08:59');
    expect(sent).toEqual([]);
    advanceTo('09:00');
    expect(sent.map((n) => n.title)).toEqual(['Call the dentist']);
    advanceTo('10:00');
    expect(sent).toHaveLength(1);
    s.stop();
  });

  it('a to-do done or deleted before its time stays quiet', () => {
    const s = make();
    s.setTasks([task({}), task({ taskId: 't2', text: 'Pay rent' })]);
    s.setTasks([task({ state: 'done' })]);
    advanceTo('09:30');
    expect(sent).toEqual([]);
    s.stop();
  });

  it('a time typed in the past stays quiet; a time moved later reminds then', () => {
    now = at('10:00');
    const s = make();
    s.setTasks([]);
    s.setTasks([task({ time: '09:00' })]);
    expect(sent).toEqual([]);
    s.setTasks([task({ time: '10:30' })]);
    advanceTo('10:30');
    expect(sent).toHaveLength(1);
    s.stop();
  });

  it('after a restart, what came due while closed is told once, in one summary', () => {
    const storage = memoryStorage();
    make(storage).setTasks([]); // last open at 08:00
    now = at('12:00');
    const s = make(storage);
    s.setTasks([task({ taskId: 'a', text: 'A', time: '09:00' }), task({ taskId: 'b', text: 'B', time: '11:00' }), task({ taskId: 'c', text: 'C', time: '13:00' })]);
    expect(sent.map((n) => n.title)).toEqual(['2 reminders you missed']);
    s.setTasks([task({ taskId: 'a', text: 'A', time: '09:00' })]);
    expect(sent).toHaveLength(1);
    s.stop();
  });

  it('the first start on a device tells nothing from before', () => {
    now = at('12:00');
    const s = make();
    s.setTasks([task({ time: '09:00' })]);
    expect(sent).toEqual([]);
    s.stop();
  });

  it('a snooze reminds again after its minutes, and only while the to-do is open', () => {
    const s = make();
    s.setTasks([task({})]);
    advanceTo('09:00');
    s.snooze('t1', 10);
    advanceTo('09:10');
    expect(sent.map((n) => n.title)).toEqual(['Call the dentist', 'Call the dentist']);
    s.snooze('t1', 60);
    s.setTasks([task({ state: 'done' })]);
    advanceTo('10:10');
    expect(sent).toHaveLength(2);
    s.stop();
  });

  it('a snooze outlives a restart', () => {
    const storage = memoryStorage();
    const first = make(storage);
    first.setTasks([task({})]);
    advanceTo('09:00');
    first.snooze('t1', 60);
    first.stop();
    const second = make(storage);
    second.setTasks([task({})]);
    advanceTo('10:00');
    expect(sent).toHaveLength(2);
    second.stop();
  });

  it('off tells nothing, and turned on again does not tell what came due meanwhile', () => {
    const s = make(memoryStorage(), false);
    s.setTasks([task({ time: '09:00' }), task({ taskId: 't2', time: '11:00' })]);
    advanceTo('10:00');
    expect(sent).toEqual([]);
    s.setEnabled(true);
    expect(sent).toEqual([]);
    advanceTo('11:00');
    expect(sent).toHaveLength(1);
    s.stop();
  });

  it('a computer that slept past several reminders tells them in one summary', () => {
    const s = make();
    s.setTasks([task({ taskId: 'a', time: '09:00' }), task({ taskId: 'b', time: '09:30' })]);
    // Asleep: no timer ran between 08:00 and 10:00; the first one after waking looks.
    now = at('10:00');
    vi.advanceTimersByTime(60_000);
    expect(sent.map((n) => n.title)).toEqual(['2 reminders you missed']);
    s.stop();
  });

  describe('extra reminders (the Home’s nudge)', () => {
    const nudge = (time = '09:00', text = '1 thing due today'): Reminder =>
      ({ key: `home-nudge@${TODAY}`, taskId: 'home-nudge', objectId: '', text, sourceTitle: 'Home', at: at(time), due: 'Today', body: 'Send the headcount (Maya)' });

    it('tells one at its time with its own words, once, however often it is set again', () => {
      const s = make();
      s.setTasks([]);
      s.setExtra([nudge()]);
      s.setExtra([nudge('09:00', '2 things due today')]);
      advanceTo('09:00');
      expect(sent).toEqual([expect.objectContaining({ title: '2 things due today', body: 'Send the headcount (Maya)', taskId: 'home-nudge' })]);
      s.setExtra([nudge()]);
      advanceTo('10:00');
      expect(sent).toHaveLength(1);
      s.stop();
    });

    it('set before the tasks, one missed while Annoto was closed is told at start', () => {
      const storage = memoryStorage();
      make(storage).setTasks([]); // last open at 08:00
      now = at('11:00');
      const s = make(storage);
      s.setExtra([nudge('09:00')]);
      expect(sent).toEqual([]);
      s.setTasks([]);
      expect(sent.map((n) => n.title)).toEqual(['1 thing due today']);
      s.stop();
    });

    it('one that turns up after its time stays quiet: it never arrives late', () => {
      now = at('10:00');
      const s = make();
      s.setTasks([]);
      s.setExtra([nudge('09:00')]);
      expect(sent).toEqual([]);
      s.stop();
    });

    it('Snooze tells it again with what it says then; gone by then, it stays quiet', () => {
      const s = make();
      s.setTasks([]);
      s.setExtra([nudge()]);
      advanceTo('09:00');
      s.snooze('home-nudge', 10);
      s.setExtra([nudge('09:00', 'Nothing else')]);
      advanceTo('09:10');
      expect(sent.map((n) => n.title)).toEqual(['1 thing due today', 'Nothing else']);
      s.snooze('home-nudge', 60);
      s.setExtra([]);
      advanceTo('10:10');
      expect(sent).toHaveLength(2);
      s.stop();
    });
  });

  it('says which reminder comes next, for the first-use explanation', () => {
    const onNext = vi.fn();
    const s = createReminderScheduler({ notify: () => {}, storage: memoryStorage(), now: () => now, today: () => TODAY, onNext });
    s.setTasks([task({ time: '09:00' })]);
    expect(onNext).toHaveBeenLastCalledWith(expect.objectContaining({ taskId: 't1' }));
    s.setTasks([]);
    expect(onNext).toHaveBeenLastCalledWith(null);
    s.stop();
  });
});
