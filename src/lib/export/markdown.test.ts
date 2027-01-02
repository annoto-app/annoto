import { describe, expect, it } from 'vitest';
import type { ProseMirrorJSON } from '../../types/domain';
import { parseMarkdown } from '../editor/markdown/parseMarkdown';
import { docToMarkdown, type MarkdownContext } from './markdown';

type Mark = NonNullable<ProseMirrorJSON['marks']>[number];
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
const t = (text: string, ...marks: (string | Mark)[]): ProseMirrorJSON => ({
  type: 'text',
  text,
  ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}),
});
const p = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'paragraph', content });
const h = (level: number, text: string): ProseMirrorJSON => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const li = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'listItem', content });
const task = (state: string | null, text: string, ...more: ProseMirrorJSON[]): ProseMirrorJSON => ({
  type: 'taskItem',
  attrs: { state },
  content: [p(t(text)), ...more],
});

const ctx: MarkdownContext = {
  link: (id, label) => (id === 'gone' ? label : `Target ${id}`),
  file: (id) => (id === 'missing' ? null : `attachments/${id}.png`),
  collectionName: (id) => (id === 'c1' ? 'Reading list' : null),
};
const md = (...content: ProseMirrorJSON[]) => docToMarkdown(doc(...content), ctx);

describe('docToMarkdown', () => {
  it('returns an empty string for an empty doc', () => {
    expect(docToMarkdown({ type: 'doc' }, ctx)).toBe('');
    expect(md(p(), p())).toBe('');
  });

  it('separates blocks with one blank line', () => {
    expect(md(p(t('One')), p(), p(t('Two')))).toBe('One\n\nTwo');
  });

  it('writes headings 1-3 and skips empty ones', () => {
    expect(md(h(1, 'Big'), h(2, 'Mid'), h(3, 'Small'), { type: 'heading', attrs: { level: 2 } })).toBe('# Big\n\n## Mid\n\n### Small');
  });

  it('writes each mark', () => {
    expect(md(p(t('b', 'bold'), t(' '), t('i', 'italic'), t(' '), t('s', 'strike'), t(' '), t('c', 'code'), t(' '), t('h', 'highlight'), t(' '), t('u', 'underline'))))
      .toBe('**b** *i* ~~s~~ `c` ==h== <u>u</u>');
  });

  it('keeps a mark open across neighbouring text nodes', () => {
    expect(md(p(t('a', 'bold'), t('b', 'bold', 'italic'), t('c', 'bold')))).toBe('**a*b*c**');
  });

  it('closes a mark after text that ends in an escaped delimiter', () => {
    expect(md(p(t('a*', 'italic'), t(' b')))).toBe('*a\\** b');
  });

  it('moves spaces outside the delimiters', () => {
    expect(md(p(t('say '), t(' loud ', 'bold'), t('now')))).toBe('say  **loud** now');
  });

  it('writes links, with unsafe characters in the address encoded', () => {
    const link = { type: 'link', attrs: { href: 'https://example.com/a b(c)' } };
    expect(md(p(t('see '), t('this', link), t(' page')))).toBe('see [this](https://example.com/a%20b%28c%29) page');
  });

  it('fences code spans that hold backticks', () => {
    expect(md(p(t('a`b', 'code')))).toBe('``a`b``');
    expect(md(p(t('`x', 'code')))).toBe('`` `x ``');
  });

  it('escapes characters Markdown would read as syntax', () => {
    expect(md(p(t('2 * 3 = [six] <b> `x` $5 #tag a\\b ==no== ~~no~~ snake_case _x_')))).toBe(
      '2 \\* 3 = \\[six\\] \\<b> \\`x\\` \\$5 \\#tag a\\\\b \\=\\=no\\=\\= \\~\\~no\\~\\~ snake_case \\_x\\_',
    );
  });

  it('escapes line starts that would become blocks', () => {
    expect(md(p(t('# not a heading')), p(t('- not a list')), p(t('1. not a list')), p(t('> not a quote')), p(t('+ plus'))))
      .toBe('\\# not a heading\n\n\\- not a list\n\n1\\. not a list\n\n\\> not a quote\n\n\\+ plus');
  });

  it('writes hard breaks', () => {
    expect(md(p(t('one'), { type: 'hardBreak' }, t('- two')))).toBe('one\\\n\\- two');
  });

  it('keeps unicode text as is', () => {
    expect(md(p(t('Caffè ☕ 日本語 🎉')))).toBe('Caffè ☕ 日本語 🎉');
  });

  it('writes bullet and ordered lists, nested', () => {
    const list = { type: 'bulletList', content: [li(p(t('a')), { type: 'orderedList', attrs: { start: 3 }, content: [li(p(t('x'))), li(p(t('y')))] }), li(p(t('b')))] };
    expect(md(list)).toBe('- a\n  3. x\n  4. y\n- b');
  });

  it('indents a second paragraph inside a list item', () => {
    expect(md({ type: 'bulletList', content: [li(p(t('a')), p(t('more')))] })).toBe('- a\n\n  more');
  });

  it('writes to-dos as - [ ] / - [/] / - [x], nested and with legacy checked', () => {
    const legacy: ProseMirrorJSON = { type: 'taskItem', attrs: { checked: true }, content: [p(t('old'))] };
    const list = { type: 'taskList', content: [task('open', 'Open'), task('doing', 'Doing'), task('done', 'Done', { type: 'taskList', content: [task(null, 'Sub')] }), legacy] };
    expect(md(list)).toBe('- [ ] Open\n- [/] Doing\n- [x] Done\n  - [ ] Sub\n- [x] old');
  });

  it('writes a due date pill as a dated marker', () => {
    const item: ProseMirrorJSON = { type: 'taskItem', attrs: { state: 'open' }, content: [p(t('Pay rent '), { type: 'dueDate', attrs: { date: '2026-12-04', label: 'Today' } })] };
    expect(md({ type: 'taskList', content: [item] })).toBe('- [ ] Pay rent 📅 2026-12-04');
    const rule = 'FREQ=MONTHLY;BYMONTHDAY=4';
    const repeating = { ...item, content: [p(t('Pay rent '), { type: 'dueDate', attrs: { date: '2026-12-04', label: rule, repeat: rule } })] };
    expect(md({ type: 'taskList', content: [repeating] })).toBe('- [ ] Pay rent 📅 2026-12-04 🔁 every month on the 4th');
    const timed = { ...item, content: [p(t('Pay rent '), { type: 'dueDate', attrs: { date: '2026-12-04', label: '', time: '09:30' } })] };
    expect(md({ type: 'taskList', content: [timed] })).toBe('- [ ] Pay rent ⏰ 09:30 📅 2026-12-04');
  });

  it('quotes every line of a blockquote', () => {
    expect(md({ type: 'blockquote', content: [p(t('one')), p(t('two'))] })).toBe('> one\n>\n> two');
  });

  it('writes a callout as Obsidian and GitHub do, and reads it back as the same one', () => {
    for (const [kind, name] of [['note', 'note'], ['attention', 'warning'], ['confirm', 'question']]) {
      const callout = { type: 'blockquote', attrs: { callout: kind }, content: [p(t('one')), p(t('two'))] };
      const written = md(callout);
      expect(written).toBe(`> [!${name}]\n> one\n>\n> two`);
      expect(parseMarkdown(written)).toEqual([callout]);
    }
  });

  it('writes a toggle as <details>, its first line the summary, never open', () => {
    const toggle = { type: 'toggle', content: [p(t('Why '), t('now', 'bold'), t('?')), p(t('Rent went up.')), { type: 'bulletList', content: [li(p(t('a')))] }] };
    expect(md(toggle)).toBe('<details>\n<summary>Why **now**?</summary>\n\nRent went up.\n\n- a\n\n</details>');
    expect(md({ type: 'toggle', content: [p(t('Only a line'))] })).toBe('<details>\n<summary>Only a line</summary>\n</details>');
    expect(md({ type: 'toggle', content: [p(t('</summary> stays text'))] })).toBe('<details>\n<summary>\\</summary> stays text</summary>\n</details>');
  });

  it('fences code blocks with their language, longer when the code holds a fence', () => {
    expect(md({ type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = 1;\n**not bold**')] })).toBe('```ts\nconst a = 1;\n**not bold**\n```');
    expect(md({ type: 'codeBlock', attrs: { language: null }, content: [t('```\nx')] })).toBe('````\n```\nx\n````');
    expect(md({ type: 'codeBlock', attrs: { language: null } })).toBe('```\n\n```');
  });

  it('writes a divider', () => {
    expect(md(p(t('a')), { type: 'horizontalRule' }, p(t('b')))).toBe('a\n\n---\n\nb');
  });

  it('writes wikilinks through the context, the label when the object is gone', () => {
    expect(md(p(t('see '), { type: 'wikilink', attrs: { targetId: 'o1', label: 'Old' } }, t(' and '), { type: 'wikilink', attrs: { targetId: 'gone', label: 'Lost' } })))
      .toBe('see [[Target o1]] and [[Lost]]');
  });

  it('links images and audio notes relatively, with their caption', () => {
    const image = { type: 'image', attrs: { attachmentId: 'img', title: 'Shot', alt: '', caption: 'The *view*' } };
    const audio = { type: 'audioNote', attrs: { attachmentId: 'mem', title: '', caption: '' } };
    expect(md(image, audio)).toBe('![Shot](attachments/img.png)\n*The \\*view\\**\n\n![Audio note](attachments/mem.png)');
  });

  it('skips media without a saved file', () => {
    expect(md({ type: 'image', attrs: { attachmentId: null } }, { type: 'image', attrs: { attachmentId: 'missing', title: 'x' } })).toBe('');
  });

  it('writes a meeting recording: audio, summary, key moments, transcript', () => {
    const rec: ProseMirrorJSON = {
      type: 'meetingRecording',
      attrs: { attachmentId: 'rec', title: 'Weekly sync', summary: 'Ship on Friday.', moments: [{ at: '00:10', title: 'Release', line: 'Moved to Friday.' }] },
      content: [p(t('Alex: hello')), p(t('Sam: hi'))],
    };
    expect(md(rec)).toBe(
      '![Weekly sync](attachments/rec.png)\n\nShip on Friday.\n\n- 00:10 **Release**: Moved to Friday.\n\n> [!quote]- Transcript\n> Alex: hello\n>\n> Sam: hi',
    );
  });

  it('writes note blocks: checklist, decision, tracker, link preview', () => {
    const checklist = { type: 'checklist', attrs: { name: 'Packing' }, content: [{ type: 'taskList', content: [task('done', 'Passport')] }] };
    const decision = {
      type: 'decision',
      attrs: { name: 'Venue', chosen: 'b', why: 'Closer', options: [{ id: 'a', title: 'Hall', pros: ['Big', ''], cons: ['Far'] }, { id: 'b', title: 'Cafe', pros: [], cons: [] }] },
    };
    const tracker = { type: 'tracker', attrs: { name: 'Water', value: 3, goal: 8 } };
    const link = { type: 'linkPreview', attrs: { url: 'https://example.com', title: 'Example', desc: 'A site' } };
    expect(md(checklist, decision, tracker, link)).toBe([
      '**Packing**\n- [x] Passport',
      '**Venue**\n- **Hall**\n  - Pro: Big\n  - Con: Far\n- **Cafe** (chosen)\n\nWhy: Closer',
      '**Water**: 3 / 8',
      '[Example](https://example.com)\nA site',
    ].join('\n\n'));
  });

  it('writes embedded objects as links and collections by name', () => {
    expect(md({ type: 'objectEmbed', attrs: { objectId: 'o2' } }, { type: 'queryEmbed', attrs: { queryId: 'c1' } }, { type: 'queryEmbed', attrs: { queryId: 'nope' } }, { type: 'objectEmbed', attrs: { objectId: null } }))
      .toBe('[[Target o2]]\n\n*Collection: Reading list*');
  });

  describe('tables', () => {
    const cell = (type: string, attrs: Record<string, unknown> | undefined, ...content: ProseMirrorJSON[]): ProseMirrorJSON =>
      ({ type, ...(attrs ? { attrs } : {}), content: content.length ? content : [p()] });
    const th = (text: string, attrs?: Record<string, unknown>) => cell('tableHeader', attrs, p(t(text)));
    const td = (text: string, attrs?: Record<string, unknown>) => cell('tableCell', attrs, p(t(text)));
    const tr = (...cells: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'tableRow', content: cells });
    const table = (...rows: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'table', content: rows });

    it('writes a GitHub-flavoured table: header, delimiter row, body', () => {
      expect(md(p(t('Team')), table(tr(th('Name'), th('Role')), tr(td('Ada'), td('Engineer')), tr(td('Grace'), td(''))), p(t('End'))))
        .toBe('Team\n\n| Name | Role |\n| --- | --- |\n| Ada | Engineer |\n| Grace |  |\n\nEnd');
    });

    it('keeps marks and links in cells, escapes pipes, and joins a cell\'s lines with <br>', () => {
      const linked = cell('tableCell', undefined, p({ type: 'wikilink', attrs: { targetId: 'o1', label: 'x' } }, t(' a|b', 'bold')));
      const lines = cell('tableCell', undefined, p(t('one'), { type: 'hardBreak' }, t('two')), p(t('three')));
      expect(md(table(tr(th('A'), th('B')), tr(linked, lines))))
        .toBe('| A | B |\n| --- | --- |\n| [[Target o1]] **a\\|b** | one<br>two<br>three |');
    });

    it('escapes every pipe so it never splits the row, backslashes before it included', () => {
      const cells = [td('a\\|b'), cell('tableCell', undefined, p(t('x|y', 'code'))), cell('tableCell', undefined, p(t('x\\|y', 'code')))];
      // GFM splits a row at a pipe after an even run of backslashes: text has its backslashes doubled, so one more;
      // code is raw, and a pipe after one backslash there is already escaped.
      expect(md(table(tr(th('A'), th('B'), th('C')), tr(...cells))).split('\n')[2]).toBe('| a\\\\\\|b | `x\\|y` | `x\\|y` |');
    });

    it('writes a list in a cell as its lines', () => {
      const listed = cell('tableCell', undefined, { type: 'bulletList', content: [li(p(t('Ada'))), li(p(t('Grace')))] });
      expect(md(table(tr(th('Who')), tr(listed)))).toBe('| Who |\n| --- |\n| - Ada<br>- Grace |');
    });

    it('keeps a backslash that ends a line in a cell', () => {
      const broken = cell('tableCell', undefined, p(t('C:\\'), { type: 'hardBreak' }, t('x')));
      const listed = cell('tableCell', undefined, { type: 'bulletList', content: [li(p(t('D:\\'))), li(p(t('y')))] });
      expect(md(table(tr(th('A'), th('B')), tr(broken, listed))).split('\n')[2]).toBe('| C:\\\\<br>x | - D:\\\\<br>- y |');
    });

    it('writes column alignment in the delimiter row', () => {
      expect(md(table(tr(th('L', { align: 'left' }), th('C', { align: 'center' }), th('R', { align: 'right' }), th('N')), tr(td('1'), td('2'), td('3'), td('4')))))
        .toBe('| L | C | R | N |\n| :--- | :---: | ---: | --- |\n| 1 | 2 | 3 | 4 |');
    });

    it('uses the first row as the header when the table has none', () => {
      expect(md(table(tr(td('a'), td('b')), tr(td('c'), td('d'))))).toBe('| a | b |\n| --- | --- |\n| c | d |');
    });

    it('spreads merged cells into empty ones and pads short rows', () => {
      expect(md(table(
        tr(th('Wide', { colspan: 2 }), th('C')),
        tr(td('Tall', { rowspan: 2 }), td('b'), td('c')),
        tr(td('e')),
      ))).toBe('| Wide |  | C |\n| --- | --- | --- |\n| Tall | b | c |\n|  | e |  |');
    });

    it('skips a table without rows', () => {
      expect(md(table(), p(t('after')))).toBe('after');
    });
  });

  it('keeps the words of unknown nodes and drops unknown atoms', () => {
    expect(md({ type: 'callout', content: [p(t('inside'))] }, { type: 'mystery' }, p(t('a'), { type: 'sparkle' }, t('b')))).toBe('inside\n\nab');
  });
});
