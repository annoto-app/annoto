import { describe, it, expect } from 'vitest';
import { extractWikilinks, wikilinkNodeJSON } from './wikilink';

describe('extractWikilinks', () => {
  it('returns [] for a plain doc', () => {
    expect(extractWikilinks({ type: 'doc', content: [{ type: 'paragraph' }] })).toEqual([]);
  });

  it('collects a single wikilink target', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'see ' },
          { type: 'wikilink', attrs: { targetId: 'o1', label: 'One' } },
        ] },
      ],
    };
    expect(extractWikilinks(doc)).toEqual(['o1']);
  });

  it('collects nested links and dedupes', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: 'o1', label: 'a' } }] },
        { type: 'bulletList', content: [
          { type: 'listItem', content: [
            { type: 'paragraph', content: [
              { type: 'wikilink', attrs: { targetId: 'o2', label: 'b' } },
              { type: 'wikilink', attrs: { targetId: 'o1', label: 'a' } },
            ] },
          ] },
        ] },
      ],
    };
    expect(extractWikilinks(doc).sort()).toEqual(['o1', 'o2']);
  });

  it('tolerates malformed input', () => {
    expect(extractWikilinks(null as never)).toEqual([]);
    expect(extractWikilinks({ type: 'doc' })).toEqual([]);
    expect(extractWikilinks({ type: 'wikilink', attrs: {} } as never)).toEqual([]);
  });

  it('extractWikilinks collects objectEmbed targets', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'objectEmbed', attrs: { objectId: 'o1' } },
        ] },
      ],
    };
    expect(extractWikilinks(doc)).toEqual(['o1']);
  });

  it('extractWikilinks dedupes wikilink + embed to the same target', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'wikilink', attrs: { targetId: 'o1', label: 'One' } },
          { type: 'objectEmbed', attrs: { objectId: 'o1' } },
        ] },
      ],
    };
    expect(extractWikilinks(doc)).toEqual(['o1']);
  });

  it('objectEmbed with missing objectId attr contributes nothing', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'objectEmbed', attrs: {} },
        ] },
      ],
    };
    expect(extractWikilinks(doc)).toEqual([]);
  });

  it('wikilinkNodeJSON builds a node with attrs', () => {
    expect(wikilinkNodeJSON('o9', 'Nine')).toEqual({
      type: 'wikilink',
      attrs: { targetId: 'o9', label: 'Nine' },
    });
  });
});
