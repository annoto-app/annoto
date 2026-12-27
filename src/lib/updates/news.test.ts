import { describe, expect, it } from 'vitest';
import { markComing, markSeen, newsAtStart, SEEN_KEY } from './news';

function storage(seen?: string): Storage {
  const map = new Map<string, string>(seen ? [[SEEN_KEY, seen]] : []);
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } } as Storage;
}
const at = (s: Storage | null, current: string, fresh = false) => newsAtStart(s, { current, fresh });

describe('the news of a start', () => {
  it('tells a newer version once', () => {
    const s = storage('0.5.0');
    expect(at(s, '0.5.2')).toEqual({ from: '0.5.0', arriving: false });
    markSeen(s, '0.5.2');
    expect(at(s, '0.5.2')).toBeNull();
  });

  it('opens on the update\'s colour only when the update brought it here', () => {
    const s = storage('0.5.0');
    markComing(s, '0.5.2');
    expect(at(s, '0.5.2')).toEqual({ from: '0.5.0', arriving: true });
    expect(at(s, '0.5.1')?.arriving).toBe(false); // the update failed, or another version was installed by hand
    markSeen(s, '0.5.2');
    expect(at(s, '0.5.3')?.arriving).toBe(false);
  });

  it('tells this version alone to someone whose Annoto kept no note of the last one', () => {
    expect(at(storage(), '0.5.3')).toEqual({ from: null, arriving: false });
  });

  it('says nothing on a first install, after a step back, or with no storage to remember it', () => {
    expect(at(storage(), '0.5.3', true)).toBeNull();
    expect(at(storage('0.6.0'), '0.5.3')).toBeNull();
    expect(at(null, '0.5.3')).toBeNull();
  });
});
