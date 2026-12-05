import { describe, it, expect } from 'vitest';
import { dueMoment, formatTime, isTime, parseTimeText, splitTime } from './time';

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
