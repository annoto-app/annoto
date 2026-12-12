import { describe, it, expect } from 'vitest';
import { dueMoment, durationBetween, formatTime, formatTimeRange, isDuration, isTime, minutesOf, parseTimeText, splitTime, timeAt } from './time';

describe('parseTimeText', () => {
  it.each([
    ['9am', '09:00'], ['9 am', '09:00'], ['9:30', '09:30'], ['9.30pm', '21:30'], ['21:00', '21:00'],
    ['12am', '00:00'], ['12pm', '12:00'], ['at 9', '09:00'], ['at 9 pm', '21:00'], ['7p', '19:00'],
    ['noon', '12:00'], ['0:05', '00:05'],
  ])('reads %s as %s', (text, time) => {
    expect(parseTimeText(text)).toBe(time);
  });

  it.each(['3', '15', '13pm', '0am', '24:00', '9:60', 'dec 3', '', 'at'])('is not a time: %s', (text) => {
    expect(parseTimeText(text)).toBeNull();
  });
});

describe('splitTime', () => {
  it('takes a time off the end, leaving the date or rule', () => {
    expect(splitTime('tomorrow 9am')).toEqual({ rest: 'tomorrow', time: '09:00' });
    expect(splitTime('fri at 5 pm')).toEqual({ rest: 'fri', time: '17:00' });
    expect(splitTime('every monday 9:30')).toEqual({ rest: 'every monday', time: '09:30' });
    expect(splitTime('9am')).toEqual({ rest: '', time: '09:00' });
  });

  it('leaves a query without a time as it is ("Dec 3" is a date)', () => {
    expect(splitTime('dec 3')).toEqual({ rest: 'dec 3', time: null });
    expect(splitTime('every 2 weeks')).toEqual({ rest: 'every 2 weeks', time: null });
  });
});

describe('time values', () => {
  it('isTime takes only HH:MM, 24-hour', () => {
    expect(isTime('09:30')).toBe(true);
    expect([isTime('9:30'), isTime('24:00'), isTime(null), isTime(930)]).toEqual([false, false, false, false]);
  });

  it('dueMoment is that wall-clock time on this computer', () => {
    const at = dueMoment('2026-12-07', '09:30');
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()]).toEqual([2026, 11, 7, 9, 30]);
  });

  it('formatTime shows hours and minutes as this computer does', () => {
    expect(formatTime('21:05')).toMatch(/(9|21).05/);
  });
});

describe('durations', () => {
  it('takes whole minutes from one to a day', () => {
    expect([1, 30, 1440].every(isDuration)).toBe(true);
    expect([0, -15, 1441, 22.5, '30', null, undefined, Number.NaN].some(isDuration)).toBe(false);
  });

  it('turns times into minutes and back, wrapping past midnight', () => {
    expect(minutesOf('09:45')).toBe(585);
    expect(timeAt(585)).toBe('09:45');
    expect(timeAt(1500)).toBe('01:00');
    expect(timeAt(-15)).toBe('23:45');
  });

  it('counts an end at or before the start as the next day', () => {
    expect(durationBetween('09:00', '09:45')).toBe(45);
    expect(durationBetween('23:00', '01:00')).toBe(120);
    expect(durationBetween('09:00', '09:00')).toBe(1440);
  });

  it('shows a range on this computer\'s clock', () => {
    const range = formatTimeRange('09:00', 45);
    expect(range).toContain(formatTime('09:00').replace(/\s?[AP]M$/i, ''));
    expect(range).toMatch(/45/);
  });
});
