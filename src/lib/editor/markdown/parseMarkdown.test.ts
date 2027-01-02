import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { richDocExtensions } from '../extensions';
import { looksLikeMarkdown, parseInline, parseMarkdown, type MarkdownReadContext } from './parseMarkdown';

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

  it('reads the callouts of Obsidian and GitHub, each name as the nearest kind', () => {
    const callout = (kind: string | null, ...content: object[]) => ({ type: 'blockquote', ...(kind ? { attrs: { callout: kind } } : {}), content });
    expect(parse('> [!WARNING]\n> Book by Friday.')).toEqual([callout('attention', p(t('Book by Friday.')))]);
    expect(parse('> [!question]- Which hotel?\n> Ask **Marta**.')).toEqual([
      callout('confirm', p(t('Which hotel?', 'bold')), p(t('Ask '), t('Marta', 'bold'), t('.'))),
    ]);
    expect(parse('> [!tip]')).toEqual([callout('note', { type: 'paragraph' })]);
    expect(parse('> [!my-own] Title')).toEqual([callout('note', p(t('Title', 'bold')))]);
    expect(parse('> [!constructor] x')).toEqual([callout('note', p(t('x', 'bold')))]);
  });

  it('a quote callout is a quote, and a link in brackets is no callout', () => {
    expect(parse('> [!quote]- Transcript\n> Alex: hello')).toEqual([{ type: 'blockquote', content: [p(t('Transcript', 'bold')), p(t('Alex: hello'))] }]);
    expect(parse('> [!] hm')).toEqual([{ type: 'blockquote', content: [p(t('[!] hm'))] }]);
  });

  it('a table in a quote stays a table', () => {
    expect(parse('> | a | b |\n> |---|---|\n> | 1 | 2 |')[0]).toMatchObject({ type: 'blockquote', content: [{ type: 'table' }] });
  });
});

describe('parseMarkdown: what notes and Annoto\'s export write', () => {
  const task = (state: string, ...content: object[]) => ({ type: 'taskItem', attrs: { checked: state === 'done', state }, content });

  it('reads backslash escapes as the character, never as syntax', () => {
    expect(parse('\\# not a heading \\*plain\\* a\\_b \\[x\\] \\=\\=no\\=\\=')).toEqual([p(t('# not a heading *plain* a_b [x] ==no=='))]);
    expect(parse('\\- not a list\n\n1\\. not numbered\n\n\\> not a quote').map((n) => n.type)).toEqual(['paragraph', 'paragraph', 'paragraph']);
  });

  it('reads highlight, underline, a doing to-do and its due date', () => {
    expect(parseInline('==hi== <u>under</u>')).toEqual([t('hi', 'highlight'), t(' '), t('under', 'underline')]);
    expect(parse('- [/] Review 📅 2026-12-04\n- [x] Done')).toEqual([{ type: 'taskList', content: [
      task('doing', p(t('Review '), { type: 'dueDate', attrs: { date: '2026-12-04', label: '' } })),
      task('done', p(t('Done'))),
    ] }]);
  });

  it('closes bold on the last stars of a run: **bold *both***', () => {
    expect(parseInline('**bold *both***')).toEqual([t('bold ', 'bold'), { type: 'text', text: 'both', marks: [{ type: 'italic' }, { type: 'bold' }] }]);
  });

  it('reads a repeat after the date (Annoto\'s export) or before it (Obsidian Tasks)', () => {
    const pill = (date: string, rule: string) => ({ type: 'dueDate', attrs: { date, label: rule, repeat: rule, time: null } });
    expect(parseInline('Water 📅 2026-12-10 🔁 every Monday and Thursday')).toEqual([t('Water '), pill('2026-12-10', 'FREQ=WEEKLY;BYDAY=MO,TH')]);
    // `every week` takes the date's weekday (2026-12-10 is a Thursday).
    expect(parseInline('Bins 🔁 every week 📅 2026-12-10')).toEqual([t('Bins '), pill('2026-12-10', 'FREQ=WEEKLY;BYDAY=TH')]);
    expect(parseInline('X 📅 2026-12-10 🔁 when it rains')).toEqual([t('X '), { type: 'dueDate', attrs: { date: '2026-12-10', label: '' } }, t(' 🔁 when it rains')]);
  });

  it('reads the time Annoto\'s export writes before a date; a ⏰ elsewhere stays text', () => {
    expect(parseInline('Call ⏰ 09:30 📅 2026-12-10 🔁 every Monday')).toEqual([t('Call '), { type: 'dueDate', attrs: {
      date: '2026-12-10', label: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=30', repeat: 'FREQ=WEEKLY;BYDAY=MO', time: '09:30' } }]);
    expect(parseInline('Call ⏰ 21:00 📅 2026-12-10')).toEqual([t('Call '), { type: 'dueDate', attrs: {
      date: '2026-12-10', label: 'BYHOUR=21;BYMINUTE=0', repeat: null, time: '21:00' } }]);
    expect(parseInline('Wake ⏰ 07:00 then 📅 2026-12-10')).toEqual([t('Wake ⏰ 07:00 then '), { type: 'dueDate', attrs: { date: '2026-12-10', label: '' } }]);
    expect(parseInline('Odd ⏰ 25:00 📅 2026-12-10')).toEqual([t('Odd ⏰ 25:00 '), { type: 'dueDate', attrs: { date: '2026-12-10', label: '' } }]);
  });

  it('keeps spaced delimiters as text: a == b, 2 ** 3', () => {
    expect(parseInline('a == b == c and 2 ** 3 ** 4')).toEqual([t('a == b == c and 2 ** 3 ** 4')]);
  });

  it('reads a fence longer than the backticks inside it', () => {
    expect(parse('````md\n```\ninner\n```\n````')).toEqual([{ type: 'codeBlock', attrs: { language: 'md' }, content: [t('```\ninner\n```')] }]);
  });

  it('keeps paragraphs, code and lists inside an item; blank lines between items keep one list', () => {
    expect(parse('- one\n\n  more of one\n  ```\n  code\n  ```\n\n- two\n\t- tab nested')).toEqual([{ type: 'bulletList', content: [
      { type: 'listItem', content: [p(t('one')), p(t('more of one')), { type: 'codeBlock', attrs: { language: null }, content: [t('code')] }] },
      { type: 'listItem', content: [p(t('two')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('tab nested'))] }] }] },
    ] }]);
  });

  it('reads a backslash or two spaces at a line end as a break; lineBreaks keeps every line break', () => {
    const br = { type: 'hardBreak' };
    expect(parse('one\\\ntwo  \nthree\nfour')).toEqual([p(t('one'), br, t('two'), br, t('three four'))]);
    expect(parseMarkdown('one\ntwo', { lineBreaks: true })).toEqual([p(t('one'), br, t('two'))]);
  });

  it('links bare addresses and <autolinks>, and a link inside a label gives way to the label\'s', () => {
    const link = (text: string, href: string) => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] });
    expect(parseInline('see https://annoto.app/docs. or <https://x.org>')).toEqual([t('see '), link('https://annoto.app/docs', 'https://annoto.app/docs'), t('. or '), link('https://x.org', 'https://x.org')]);
    expect(parseInline('[https://a.org](https://b.org)')).toEqual([link('https://a.org', 'https://b.org')]);
  });

  it('without a context, wikilinks, images and relative links stay as written', () => {
    expect(parseInline('[[Note]] ![p](a.png) [n](n.md)')).toEqual([t('[[Note]] ![p](a.png) [n](n.md)')]);
  });
});

describe('parseMarkdown with a context', () => {
  const link = (label: string) => ({ type: 'wikilink', attrs: { targetId: `id:${label}`, label } });
  const image = (src: string) => ({ type: 'image', attrs: { attachmentId: `file:${src}`, alt: '', title: '', caption: '' } });
  const tags: string[] = [];
  const ctx: MarkdownReadContext = {
    wikilink: (target, alias, embed) => (target === 'Missing' ? null : embed ? image(target) : link(alias ?? target)),
    file: (src) => (src.endsWith('.png') ? image(src) : null),
    relativeLink: (path, label) => (path.endsWith('.md') ? link(`${label}@${path}`) : null),
    tag: (name) => tags.push(name),
    lineBreaks: true,
  };
  const read = (md: string) => {
    const nodes = parseMarkdown(md, ctx);
    schema.nodeFromJSON({ type: 'doc', content: nodes }).check();
    return nodes;
  };

  it('resolves wikilinks with aliases and headings; an unknown one stays text', () => {
    expect(read('See [[Atlas]], [[Q3 - Q4 plan|Q3 / Q4]] and [[Missing]]')).toEqual([
      p(t('See '), link('Atlas'), t(', '), link('Q3 / Q4'), t(' and [[Missing]]')),
    ]);
  });

  it('puts images and embeds on their own, between the text around them', () => {
    expect(read('Before ![shot](attachments/shot%201.png) after\n![[pic.png]]')).toEqual([
      p(t('Before')), image('attachments/shot 1.png'), p(t('after')), image('pic.png'),
    ]);
    expect(read('- [ ] ![](a.png)')).toEqual([{ type: 'taskList', content: [
      { type: 'taskItem', attrs: { checked: false, state: 'open' }, content: [{ type: 'paragraph' }, image('a.png')] },
    ] }]);
  });

  it('turns relative links to notes into links; a link to another file keeps its words; unsafe ones too', () => {
    expect(read('[Plan](../Projects/Plan%20B.md) [doc](file.pdf) [x](javascript:void)')).toEqual([
      p(link('Plan@../Projects/Plan B.md'), t(' doc x')),
    ]);
  });

  it('reports #tags but not headings, escaped hashes, numbers, code or a hash inside a word', () => {
    tags.length = 0;
    read('# Title\n\n#idea and #work/deep, \\#not, #2026, C#, `#code`, a#b');
    expect(tags).toEqual(['idea', 'work/deep']);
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

describe('parseMarkdown: <details>', () => {
  const toggle = (...content: object[]) => ({ type: 'toggle', content });

  it('reads a <details> as a toggle, its summary the first line, Markdown inside', () => {
    expect(parse('<details>\n<summary>Why **now**?</summary>\n\nRent went up.\n\n- a\n\n</details>\n\nAfter')).toEqual([
      toggle(p(t('Why '), t('now', 'bold'), t('?')), p(t('Rent went up.')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('a'))] }] }),
      p(t('After')),
    ]);
  });

  it('reads the summary on the same line, <details open>, nested ones and a missing end', () => {
    expect(parse('<details open><summary>Q</summary>\nA\n</details>')).toEqual([toggle(p(t('Q')), p(t('A')))]);
    expect(parse('<details>\n<summary>Outer</summary>\n<details>\n<summary>Inner</summary>\ndeep\n</details>\nafter inner\n</details>')).toEqual([
      toggle(p(t('Outer')), toggle(p(t('Inner')), p(t('deep'))), p(t('after inner'))),
    ]);
    expect(parse('<details>\n<summary>Q</summary>\nA')).toEqual([toggle(p(t('Q')), p(t('A')))]);
  });

  it('without a summary takes the first paragraph as the first line, or an empty one', () => {
    expect(parse('<details>\nA\n</details>')).toEqual([toggle(p(t('A')))]);
    expect(parse('<details>\n- a\n</details>')).toEqual([toggle({ type: 'paragraph' }, { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('a'))] }] })]);
  });

  it('counts as Markdown when pasted as text', () => {
    expect(looksLikeMarkdown('<details>\n<summary>Q</summary>\nA\n</details>')).toBe(true);
  });
});
