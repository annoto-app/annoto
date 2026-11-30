import { describe, it, expect } from 'vitest';
import { emptyDoc, paragraphDoc, readContent, docToPlainText } from './content';

describe('content helpers', () => {
  it('emptyDoc is a doc with one empty paragraph', () => {
    expect(emptyDoc()).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  it('paragraphDoc wraps text in a paragraph', () => {
    expect(paragraphDoc('hi')).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }],
    });
  });

  it('paragraphDoc with empty string yields an empty paragraph', () => {
    expect(paragraphDoc('')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  it('readContent passes through a well-formed BlockContent', () => {
    const c = { doc: paragraphDoc('x'), attrs: { level: 2 as const } };
    expect(readContent(c)).toEqual(c);
  });

  it('readContent converts a legacy { text } row to a paragraph doc', () => {
    expect(readContent({ text: 'legacy' })).toEqual({ doc: paragraphDoc('legacy') });
  });

  it('readContent falls back to an empty doc for malformed input', () => {
    expect(readContent(null)).toEqual({ doc: emptyDoc() });
    expect(readContent({ nonsense: true })).toEqual({ doc: emptyDoc() });
  });

  it('docToPlainText extracts concatenated text', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'c' }] },
      ],
    };
    expect(docToPlainText(doc)).toBe('ab\nc');
  });

  // GH #40: wikilink label text must survive plaintext extraction so FTS can match it.
  it('docToPlainText includes inline wikilink labels', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'Hello ' },
          { type: 'wikilink', attrs: { targetId: 'o1', label: 'Dana' } },
        ] },
      ],
    };
    expect(docToPlainText(doc)).toBe('Hello Dana');
  });
});
