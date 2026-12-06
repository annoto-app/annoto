import { describe, expect, it } from 'vitest';
import { IDLE_MS, passDue, passNote, type PassState } from './dailyPass';
import { obj } from './fixtures';

const TODAY = '2026-12-05';
const state = (over: Partial<PassState> = {}): PassState => ({ on: true, lastDay: '2026-12-04', today: TODAY, idleMs: IDLE_MS, busy: false, modelReady: true, ...over });

describe('the Daily-note pass', () => {
  it('runs once a day, when on, idle, the model ready and not busy', () => {
    expect(passDue(state())).toBe(true);
    expect(passDue(state({ lastDay: null }))).toBe(true);
    expect(passDue(state({ lastDay: TODAY }))).toBe(false);
    expect(passDue(state({ on: false }))).toBe(false);
    expect(passDue(state({ idleMs: IDLE_MS - 1 }))).toBe(false);
    expect(passDue(state({ busy: true }))).toBe(false);
    expect(passDue(state({ modelReady: false }))).toBe(false);
  });

  it('reads yesterday’s Daily note', () => {
    const objects = [obj('t', 'daily', TODAY), obj('y', 'daily', '2026-12-04'), obj('p', 'page', '2026-12-04')];
    expect(passNote(objects, 'daily', TODAY)?.id).toBe('y');
    expect(passNote(objects, 'daily', '2026-12-10')).toBeNull();
  });
});
