import { describe, expect, it } from 'vitest';
import { isWebLink, linkParts } from './webLink';

describe('web links', () => {
  it('is one address and nothing else', () => {
    expect(isWebLink('https://example.com/a')).toBe(true);
    expect(isWebLink('see https://example.com')).toBe(false);
    expect(isWebLink('ftp://example.com')).toBe(false);
  });

  it('reads as its site and what follows', () => {
    expect(linkParts('https://www.example.com/article-on-calm-software')).toEqual({ site: 'example.com', rest: '/article-on-calm-software' });
    expect(linkParts('https://example.com/')).toEqual({ site: 'example.com', rest: '' });
    expect(linkParts('https://example.com:8080/caf%C3%A9?q=1#top')).toEqual({ site: 'example.com:8080', rest: '/café?q=1#top' });
    expect(linkParts('https://example.com/100%')).toEqual({ site: 'example.com', rest: '/100%' });
    expect(linkParts('Look into standing desks')).toBeNull();
    expect(linkParts('https://[')).toBeNull();
  });
});
