import { describe, it, expect } from 'vitest';
import { extractWikilinks, splitAlias, wikilinkNodeJSON, withLiveLabels } from './wikilink';
import type { ProseMirrorJSON } from '../../types/domain';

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

describe('withLiveLabels', () => {
  const link = (targetId: string, label: string, alias?: string | null): ProseMirrorJSON => ({
    type: 'wikilink',
    attrs: alias === undefined ? { targetId, label } : { targetId, label, alias },
  });
  const docOf = (...inline: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: inline }] });
  const titles = new Map([['o1', 'Launch plan v2'], ['o2', 'Café ☕ Zürich'], ['o3', '']]);
  const titleOf = (id: string) => titles.get(id);

  it('gives a link its target\'s current title', () => {
    const out = withLiveLabels(docOf({ type: 'text', text: 'see ' }, link('o1', 'Launch plan')), titleOf);
    expect(out.content?.[0].content?.[1].attrs).toEqual({ targetId: 'o1', label: 'Launch plan v2' });
  });

  it('keeps a custom alias, whatever the target is called now', () => {
    const out = withLiveLabels(docOf(link('o1', 'Launch plan', 'the plan')), titleOf);
    expect(out.content?.[0].content?.[0].attrs).toMatchObject({ label: 'the plan', alias: 'the plan' });
  });

  it('follows unicode titles and names an untitled target Untitled', () => {
    const out = withLiveLabels(docOf(link('o2', 'Cafe'), link('o3', 'Old')), titleOf);
    expect(out.content?.[0].content?.map((n) => n.attrs?.label)).toEqual(['Café ☕ Zürich', 'Untitled']);
  });

  it('keeps the saved label when the target is not here', () => {
    const out = withLiveLabels(docOf(link('gone', 'Old name')), titleOf);
    expect(out.content?.[0].content?.[0].attrs?.label).toBe('Old name');
  });

  it('does not change the doc it is given', () => {
    const doc = docOf(link('o1', 'Launch plan'));
    const before = JSON.stringify(doc);
    withLiveLabels(doc, titleOf);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('refreshes links nested in lists and returns the same doc when nothing changes', () => {
    const nested: ProseMirrorJSON = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [docOf(link('o1', 'x')).content![0]] }] }] };
    expect(withLiveLabels(nested, titleOf).content?.[0].content?.[0].content?.[0].content?.[0].attrs?.label).toBe('Launch plan v2');
    const fresh = docOf({ type: 'text', text: 'plain' }, link('o1', 'Launch plan v2'));
    expect(withLiveLabels(fresh, titleOf)).toBe(fresh);
  });
});

describe('splitAlias', () => {
  it('reads [[Title|alias]] as a search and the text the link shows', () => {
    expect(splitAlias('Launch plan|the plan')).toEqual({ search: 'Launch plan', alias: 'the plan' });
  });

  it('has no alias without a bar, or with nothing after it', () => {
    expect(splitAlias('Launch plan')).toEqual({ search: 'Launch plan', alias: null });
    expect(splitAlias('Launch plan| ')).toEqual({ search: 'Launch plan', alias: null });
  });

  it('keeps unicode and later bars in the alias', () => {
    expect(splitAlias('Café|le café | bis')).toEqual({ search: 'Café', alias: 'le café | bis' });
  });
});
