import { describe, expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { frontMatter, noteMarkdown, yamlScalar } from './note';
import type { MarkdownContext } from './markdown';

const ctx: MarkdownContext = { link: (id) => `Note ${id}`, file: () => null, collectionName: () => null };

const type: ObjectType = {
  id: 'book', name: 'Book', icon: null, color: null, isBuiltin: false, createdAt: '', updatedAt: '',
  properties: [
    { id: 'p1', name: 'Author', kind: 'text' },
    { id: 'p2', name: 'Pages', kind: 'number' },
    { id: 'p3', name: 'Read on', kind: 'date' },
    { id: 'p4', name: 'Owned', kind: 'checkbox' },
    { id: 'p5', name: 'Status', kind: 'label', choices: ['To read', 'Reading'] },
    { id: 'p6', name: 'Related', kind: 'object' },
    { id: 'p7', name: 'Lent', kind: 'checkbox' },
    { id: 'p8', name: 'Reading', kind: 'checkbox' },
    { id: 'p9', name: 'tags', kind: 'text' },
    { id: 'p10', name: 'Empty', kind: 'text' },
  ],
};

const object = (over: Partial<AnnotoObject> = {}): AnnotoObject => ({
  id: 'obj-1', typeId: 'book', title: 'Dune', inbox: false,
  createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-02T10:30:00.000Z',
  properties: null, ...over,
});

describe('yamlScalar', () => {
  it('leaves plain words and dates bare', () => {
    expect(yamlScalar('Frank Herbert')).toBe('Frank Herbert');
    expect(yamlScalar('2026-12-04')).toBe('2026-12-04');
    expect(yamlScalar('Caffè ☕')).toBe('Caffè ☕');
  });

  it('quotes what YAML would read as something else', () => {
    expect(yamlScalar('')).toBe('""');
    expect(yamlScalar('true')).toBe('"true"');
    expect(yamlScalar('No')).toBe('"No"');
    expect(yamlScalar('42')).toBe('"42"');
    expect(yamlScalar('1_000')).toBe('"1_000"');
    expect(yamlScalar('a: b')).toBe('"a: b"');
    expect(yamlScalar('- dash')).toBe('"- dash"');
    expect(yamlScalar('#tag')).toBe('"#tag"');
    expect(yamlScalar('say "hi"')).toBe('"say \\"hi\\""');
    expect(yamlScalar('two\nlines')).toBe('"two\\nlines"');
    expect(yamlScalar('[[Link]]')).toBe('"[[Link]]"');
    expect(yamlScalar(' padded')).toBe('" padded"');
  });

  it('writes numbers and booleans bare', () => {
    expect(yamlScalar(3)).toBe('3');
    expect(yamlScalar(false)).toBe('false');
  });
});

describe('frontMatter', () => {
  it('writes scalars and lists between --- fences', () => {
    expect(frontMatter([['title', 'Dune'], ['tags', ['sci-fi', 'to read']], ['none', []]])).toBe('---\ntitle: Dune\ntags:\n  - sci-fi\n  - to read\n---');
  });
});

describe('noteMarkdown', () => {
  it('writes the front matter, then the body', () => {
    const out = noteMarkdown({ object: object(), type, tags: ['sci-fi'], doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Spice.' }] }] } }, ctx);
    expect(out).toBe([
      '---',
      'title: Dune',
      'type: Book',
      'tags:',
      '  - sci-fi',
      'created: 2026-12-01T09:00:00.000Z',
      'updated: 2026-12-02T10:30:00.000Z',
      'annoto-id: obj-1',
      '---',
      '',
      'Spice.',
      '',
    ].join('\n'));
  });

  it('writes every property kind by its name, skipping empty ones', () => {
    const properties = { p1: 'Frank Herbert', p2: 412, p3: '2026-11-30', p4: 'done', p5: 'Reading', p6: ['o2', 'o3'], p7: 'open', p8: 'doing', p9: 'clash', p10: '' };
    const out = noteMarkdown({ object: object({ properties, inbox: true }), type, tags: [], doc: { type: 'doc' } }, ctx);
    expect(out).toBe([
      '---',
      'title: Dune',
      'type: Book',
      'created: 2026-12-01T09:00:00.000Z',
      'updated: 2026-12-02T10:30:00.000Z',
      'annoto-id: obj-1',
      'inbox: true',
      'Author: Frank Herbert',
      'Pages: 412',
      'Read on: 2026-11-30',
      'Owned: true',
      'Status: Reading',
      'Related:',
      '  - "[[Note o2]]"',
      '  - "[[Note o3]]"',
      'Lent: false',
      'Reading: doing',
      'tags 2: clash',
      '---',
      '',
    ].join('\n'));
  });

  it('quotes a title YAML would misread and survives an unknown type', () => {
    const out = noteMarkdown({ object: object({ title: 'Yes: really' }), type: undefined, tags: [], doc: { type: 'doc' } }, ctx);
    expect(out.split('\n').slice(1, 3)).toEqual(['title: "Yes: really"', 'created: 2026-12-01T09:00:00.000Z']);
  });
});
