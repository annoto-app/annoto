import { describe, it, expect } from 'vitest';
import { WikiLink } from './WikiLinkNode';

describe('WikiLink node', () => {
  it('is an inline atomic node named wikilink', () => {
    expect(WikiLink.name).toBe('wikilink');
    const cfg = WikiLink.config as { group?: string; inline?: boolean; atom?: boolean };
    expect(cfg.group).toBe('inline');
    expect(cfg.inline).toBe(true);
    expect(cfg.atom).toBe(true);
  });
});
