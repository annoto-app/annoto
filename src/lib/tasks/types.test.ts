import { describe, it, expect } from 'vitest';
import { nextTaskState, asTaskState, TASK_STATES } from './types';

describe('TASK_STATES', () => {
  it('contains open, doing, done in order', () => {
    expect(TASK_STATES).toEqual(['open', 'doing', 'done']);
  });
});

describe('nextTaskState', () => {
  it('advances open → doing', () => {
    expect(nextTaskState('open')).toBe('doing');
  });

  it('advances doing → done', () => {
    expect(nextTaskState('doing')).toBe('done');
  });

  it('wraps done → open', () => {
    expect(nextTaskState('done')).toBe('open');
  });
});

describe('asTaskState', () => {
  it('returns explicit open state', () => {
    expect(asTaskState('open', false)).toBe('open');
  });

  it('returns explicit doing state', () => {
    expect(asTaskState('doing', false)).toBe('doing');
  });

  it('returns explicit done state', () => {
    expect(asTaskState('done', false)).toBe('done');
  });

  it('explicit state wins over checked=true', () => {
    expect(asTaskState('doing', true)).toBe('doing');
  });

  it('explicit state wins over checked=false', () => {
    expect(asTaskState('open', true)).toBe('open');
  });

  it('maps legacy checked=true to done when no state', () => {
    expect(asTaskState(null, true)).toBe('done');
    expect(asTaskState(undefined, true)).toBe('done');
  });

  it('maps legacy checked=false to open when no state', () => {
    expect(asTaskState(null, false)).toBe('open');
    expect(asTaskState(undefined, false)).toBe('open');
  });

  it('maps unknown state string to open via checked fallback', () => {
    expect(asTaskState('junk', false)).toBe('open');
    expect(asTaskState('junk', true)).toBe('done');
  });
});
