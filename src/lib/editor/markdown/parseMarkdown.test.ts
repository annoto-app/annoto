import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { richDocExtensions } from '../extensions';
import { looksLikeMarkdown, parseInline, parseMarkdown } from './parseMarkdown';

const schema = getSchema(richDocExtensions(''));
/** Every result must be a doc the editor accepts. */
const parse = (md: string) => {
  const nodes = parseMarkdown(md);
  schema.nodeFromJSON({ type: 'doc', content: nodes }).check();
  return nodes;
};
const t = (text: string, ...marks: string[]) => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: object[]) => ({ type: 'paragraph', content });

describe('parseInline', () => {
  it('reads bold, italic, strikethrough and code', () => {
    expect(parseInline('a **b** *c* _d_ ~~e~~ `f`')).toEqual([
      t('a '), t('b', 'bold'), t(' '), t('c', 'italic'), t(' '), t('d', 'italic'), t(' '), t('e', 'strike'), t(' '), t('f', 'code'),
    ]);
  });

  it('nests marks and keeps code literal', () => {
    expect(parseInline('**bold _both_**')).toEqual([t('bold ', 'bold'), { type: 'text', text: 'both', marks: [{ type: 'italic' }, { type: 'bold' }] }]);
    expect(parseInline('`**not bold**`')).toEqual([t('**not bold**', 'code')]);
  });

  it('links only to web and mail addresses', () => {
    expect(parseInline('see [the docs](https://annoto.app/docs)')).toEqual([
      t('see '), { type: 'text', text: 'the docs', marks: [{ type: 'link', attrs: { href: 'https://annoto.app/docs' } }] },
    ]);
    const unsafe = parseInline('[click](javascript:alert(1))');
    expect(unsafe.map((n) => n.text).join('')).toBe('[click](javascript:alert(1))');
    expect(unsafe.every((n) => !n.marks)).toBe(true);
  });

  it('leaves snake_case and lone stars alone', () => {
    expect(parseInline('a_b_c and 2 * 3 * 4')).toEqual([t('a_b_c and 2 * 3 * 4')]);
  });
});

describe('parseMarkdown', () => {
  it('reads headings, paragraphs, quotes, rules and code', () => {
    expect(parse('# Plan\n\nFirst line\nsame paragraph\n\n> A quote\n\n---\n\n```ts\nconst a = 1;\n```\n#### Deep')).toEqual([
      { type: 'heading', attrs: { level: 1 }, content: [t('Plan')] },
      p(t('First line same paragraph')),
      { type: 'blockquote', content: [p(t('A quote'))] },
      { type: 'horizontalRule' },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = 1;')] },
      { type: 'heading', attrs: { level: 3 }, content: [t('Deep')] },
    ]);
  });

  it('keeps a hash that belongs to the heading text', () => {
    expect(parse('## Learn C#')).toEqual([{ type: 'heading', attrs: { level: 2 }, content: [t('Learn C#')] }]);
  });

  it('reads bullet, numbered and task lists, nested by indent', () => {
    expect(parse('- one\n  - one a\n- two\n\n3. third\n4. fourth\n\n- [ ] open\n- [x] done')).toEqual([
      { type: 'bulletList', content: [
        { type: 'listItem', content: [p(t('one')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('one a'))] }] }] },
        { type: 'listItem', content: [p(t('two'))] },
      ] },
      { type: 'orderedList', attrs: { start: 3 }, content: [
        { type: 'listItem', content: [p(t('third'))] }, { type: 'listItem', content: [p(t('fourth'))] },
      ] },
      { type: 'taskList', content: [
        { type: 'taskItem', attrs: { checked: false, state: 'open' }, content: [p(t('open'))] },
        { type: 'taskItem', attrs: { checked: true, state: 'done' }, content: [p(t('done'))] },
      ] },
    ]);
  });

  it('a list switching kind starts a new list; an indented line carries on its item', () => {
    const nodes = parse('- a\n  continued\n1. b');
    expect(nodes.map((n) => n.type)).toEqual(['bulletList', 'orderedList']);
    expect(JSON.stringify(nodes[0])).toContain('a continued');
  });

  it('an unclosed fence takes the rest as code; an empty quote line is fine', () => {
    expect(parse('```\nline')).toEqual([{ type: 'codeBlock', attrs: { language: null }, content: [t('line')] }]);
    expect(parse('>')).toEqual([{ type: 'blockquote', content: [{ type: 'paragraph' }] }]);
  });
});

describe('parseMarkdown tables', () => {
  const cell = (type: string, content: object[], align?: string) => ({
    type, ...(align ? { attrs: { align } } : {}), content: [content.length ? p(...content) : { type: 'paragraph' }],
  });

  it('reads a GFM table: header row, body rows, each column\'s alignment', () => {
    const nodes = parse('| Name | Role | Age |\n| :--- | :---: | ---: |\n| Ada | **Lead** | 36 |\n| Linus | Dev | 28 |');
    expect(nodes).toEqual([{ type: 'table', content: [
      { type: 'tableRow', content: [cell('tableHeader', [t('Name')], 'left'), cell('tableHeader', [t('Role')], 'center'), cell('tableHeader', [t('Age')], 'right')] },
      { type: 'tableRow', content: [cell('tableCell', [t('Ada')], 'left'), cell('tableCell', [t('Lead', 'bold')], 'center'), cell('tableCell', [t('36')], 'right')] },
      { type: 'tableRow', content: [cell('tableCell', [t('Linus')], 'left'), cell('tableCell', [t('Dev')], 'center'), cell('tableCell', [t('28')], 'right')] },
    ] }]);
  });

  it('keeps escaped pipes in the cell, reads <br> as a line break, pads short rows and cuts long ones', () => {
    const nodes = parse('| Cmd | Note |\n|---|---|\n| `a \\| b` | one<br>two |\n| only |\n| x | y | extra |');
    const rows = (nodes[0] as { content: { content: object[] }[] }).content;
    expect(JSON.stringify(rows[1].content[0])).toContain('"text":"a | b","marks":[{"type":"code"}]');
    expect(rows[1].content[1]).toMatchObject({ content: [p(t('one'), { type: 'hardBreak' }, t('two'))] });
    expect(rows[2].content).toHaveLength(2);
    expect(rows[2].content[1]).toMatchObject({ content: [{ type: 'paragraph' }] });
    expect(rows[3].content).toHaveLength(2);
  });

  it('reads rows without the outer pipes, and ends the table at a blank line or a line with no pipe', () => {
    const nodes = parse('Intro line\nName | Role\n--- | ---\nAda | Lead\nAfter the table');
    expect(nodes.map((n) => n.type)).toEqual(['paragraph', 'table', 'paragraph']);
    expect((nodes[1] as { content: object[] }).content).toHaveLength(2);
  });

  it('leaves pipes that are not a table as text', () => {
    expect(parse('a | b\nno delimiter row')).toEqual([p(t('a | b no delimiter row'))]);
    expect(parse('| a | b |\n| --- |').map((n) => n.type)).toEqual(['paragraph']); // the delimiter row must match the header
    expect(parse('Title\n---').map((n) => n.type)).toEqual(['paragraph', 'horizontalRule']);
  });

  it('a table in a quote stays a table', () => {
    expect(parse('> | a | b |\n> |---|---|\n> | 1 | 2 |')[0]).toMatchObject({ type: 'blockquote', content: [{ type: 'table' }] });
  });
});

describe('looksLikeMarkdown', () => {
  it('needs a block marker or a Markdown link', () => {
    expect(looksLikeMarkdown('## Summary\nAll good')).toBe(true);
    expect(looksLikeMarkdown('Buy:\n- milk')).toBe(true);
    expect(looksLikeMarkdown('Read [this](https://annoto.app)')).toBe(true);
    expect(looksLikeMarkdown('Just a sentence, with *stars* maybe.')).toBe(false);
  });

  it('sees a table by its delimiter row, not by a lone pipe', () => {
    expect(looksLikeMarkdown('| Name | Role |\n| --- | --- |\n| Ada | Lead |')).toBe(true);
    expect(looksLikeMarkdown('Name | Role\n:-- | --:')).toBe(true);
    expect(looksLikeMarkdown('cat a.txt | grep b')).toBe(false);
  });
});
