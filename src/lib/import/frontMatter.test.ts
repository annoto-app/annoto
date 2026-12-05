import { describe, expect, it } from 'vitest';
import { readFrontMatter } from './frontMatter';
import { frontMatter as writeFrontMatter } from '../export/note';

describe('readFrontMatter', () => {
  it('leaves a note without front matter, or with one never closed, as all body', () => {
    expect(readFrontMatter('# Hi\n\ntext')).toEqual({ data: {}, body: '# Hi\n\ntext', unread: 0 });
    expect(readFrontMatter('---\ntitle: x\nno end')).toEqual({ data: {}, body: '---\ntitle: x\nno end', unread: 0 });
  });

  it('reads scalars: text, numbers, booleans, null, quoted strings, comments', () => {
    const { data, body } = readFrontMatter([
      '---',
      'title: Re: the plan',
      'count: 12',
      'ratio: -0.5',
      'zip: 00123',
      'done: true',
      'empty:',
      'nothing: ~',
      'quoted: "line\\n\\"two\\""',
      "single: 'it''s'",
      'note: kept # a comment',
      '# a whole comment line',
      'date: 2026-12-04',
      '---',
      'Body',
    ].join('\n'));
    expect(data).toEqual({
      title: 'Re: the plan', count: 12, ratio: -0.5, zip: '00123', done: true, empty: null, nothing: null,
      quoted: 'line\n"two"', single: "it's", note: 'kept', date: '2026-12-04',
    });
    expect(body).toBe('Body');
  });

  it('reads lists as lines or in brackets, and text blocks', () => {
    const { data } = readFrontMatter([
      '---',
      'tags:',
      '  - work',
      '  - "deep focus"',
      'aliases: [Ada, "Lovelace, A.", 3]',
      'top:',
      '- flush',
      'about: |',
      '  line one',
      '  line two',
      'folded: >',
      '  one',
      '  two',
      '---',
    ].join('\n'));
    expect(data).toEqual({
      tags: ['work', 'deep focus'], aliases: ['Ada', 'Lovelace, A.', 3], top: ['flush'], about: 'line one\nline two', folded: 'one two',
    });
  });

  it('keeps a nested map as its text and counts lines it could not read', () => {
    const { data, unread } = readFrontMatter('---\nplace:\n  city: Rome\n  zip: 1\n  bad line\n---\n');
    expect(data).toEqual({ place: 'city: Rome\nzip: 1\nbad line' });
    expect(readFrontMatter('---\n: nope\nok: 1\n---\n')).toMatchObject({ data: { ok: 1 }, unread: 1 });
    expect(unread).toBe(0);
  });

  it('reads back what the export writes', () => {
    const written = writeFrontMatter([
      ['title', 'Q3 / Q4: "plan" #1'], ['type', 'Project'], ['tags', ['design', 'work']], ['annoto-id', '088066a8-f441-4daf-8744-69f8eb5c1fd9'],
      ['Status', 'Doing'], ['Points', 3], ['Done', false], ['Owner', ['[[Ada Lovelace]]']], ['Year', '2026'], ['Flag', 'yes'],
    ]);
    expect(readFrontMatter(`${written}\n\nBody\n`)).toEqual({
      data: {
        title: 'Q3 / Q4: "plan" #1', type: 'Project', tags: ['design', 'work'], 'annoto-id': '088066a8-f441-4daf-8744-69f8eb5c1fd9',
        Status: 'Doing', Points: 3, Done: false, Owner: ['[[Ada Lovelace]]'], Year: '2026', Flag: 'yes',
      },
      body: '\nBody\n',
      unread: 0,
    });
  });
});
