import { describe, it, expect } from 'vitest';
import { actionVerb, launcherItems } from './items';

const hit = { objectId: 'o1', title: 'Screenshots folder' };

describe('launcherItems', () => {
  it('empty query: just the three capture tools (no image upload)', () => {
    expect(launcherItems('', []).map((i) => i.kind === 'command' && i.command)).toEqual(['screenshot', 'clipboard', 'record']);
  });

  it('text: capture first, matching commands, then objects', () => {
    const items = launcherItems(' screen ', [hit]);
    expect(items[0]).toEqual({ kind: 'capture', text: 'screen' });
    expect(items.filter((i) => i.kind === 'command')).toHaveLength(1);
    expect(items.at(-1)).toEqual({ kind: 'open', hit });
  });

  it('a web link is saved as a link, not captured as text', () => {
    expect(launcherItems('https://example.com/a', [])[0]).toEqual({ kind: 'link', url: 'https://example.com/a' });
    expect(launcherItems('https://example.com and more', [])[0].kind).toBe('capture');
  });

  it('each kind of row names its action', () => {
    expect(launcherItems('hello', [hit]).map(actionVerb)).toEqual(['Capture', 'Open']);
    expect(actionVerb({ kind: 'link', url: 'https://a.b' })).toBe('Save');
  });

  it('typing the exact title of an existing note puts Open first, so Enter does not capture a duplicate', () => {
    const exact = { objectId: 'o2', title: 'Roadmap' };
    const items = launcherItems('roadmap ', [hit, exact]);
    expect(items[0]).toEqual({ kind: 'open', hit: exact });
    expect(items[1]).toEqual({ kind: 'capture', text: 'roadmap' });
    expect(items.filter((i) => i.kind === 'open')).toHaveLength(2);
  });
});
