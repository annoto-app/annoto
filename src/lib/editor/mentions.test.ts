import { describe, it, expect } from 'vitest';
import type { ProseMirrorJSON } from '../../types/domain';
import { findMentions, isGenericTitle, linkMention, linkMentions, mentionKey, mentionPattern } from './mentions';

type Node = ProseMirrorJSON;
const text = (t: string, marks?: Node['marks']): Node => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });
const doc = (...content: Node[]): Node => ({ type: 'doc', content });
const link = (label: string): Node => ({ type: 'wikilink', attrs: { targetId: 'other', label } });
const matches = (d: Node, title: string) => findMentions(d, title).map((m) => m.match);

describe('findMentions', () => {
  it('finds the title as a whole word, whatever its case, with the words around it', () => {
    const d = doc(para(text('Lunch with ada lovelace, then the Ada Lovelace Institute. Not adalovelace or Ada Lovelaces.')));
    const found = findMentions(d, 'Ada Lovelace');
    expect(found.map((m) => m.match)).toEqual(['ada lovelace', 'Ada Lovelace']);
    expect(found[0]).toMatchObject({ occurrences: [0], before: 'Lunch with ', after: ', then the Ada Lovelace Institute. Not adalovelace or Ada…', confidence: 1 });
    expect(found[1]).toMatchObject({ occurrences: [1], confidence: 3 });
  });

  it('skips code, links and mentions already linked, and looks inside lists and quotes', () => {
    const d = doc(
      { type: 'codeBlock', content: [text('Garden plan')] },
      para(text('See '), link('Garden plan'), text(' and '), text('Garden plan', [{ type: 'code' }]), text(' and '), text('Garden plan', [{ type: 'link', attrs: { href: 'https://example.com' } }])),
      { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('Water the garden plan beds'))] }] },
      { type: 'blockquote', content: [para(text('garden  plan'))] },
    );
    expect(matches(d, 'Garden plan')).toEqual(['garden plan', 'garden  plan']);
  });

  it("finds mentions in a toggle's first line and in the lines under it, open or closed", () => {
    const d = doc({ type: 'toggle', content: [para(text('Ask Maya Chen')), para(text('Maya Chen books the train'))] });
    expect(matches(d, 'Maya Chen')).toEqual(['Maya Chen', 'Maya Chen']);
  });

  it('counts the text of a link chip in the context but never matches it', () => {
    const d = doc(para(link('Sam Lee'), text(' and Maya Chen')));
    expect(findMentions(d, 'Maya Chen')[0]).toMatchObject({ before: 'Sam Lee and ', match: 'Maya Chen' });
    expect(matches(d, 'Sam Lee')).toEqual([]);
  });

  it('takes titles with symbols and accents literally', () => {
    expect(matches(doc(para(text('Tips for C++ and C#. c++ too.'))), 'C++')).toEqual(['C++']); // one word: as written
    expect(matches(doc(para(text('Café plans, not cafe plans'))), 'Café plans')).toEqual(['Café plans']);
    expect(mentionPattern('  ')).toBeNull();
    expect(mentionPattern('—')).toBeNull();
  });

  it('takes a one-word title only as written: everyday text uses the word too', () => {
    expect(isGenericTitle('Plugins')).toBe(true);
    expect(isGenericTitle('Weekly dev review')).toBe(false);
    const d = doc(
      para(text('missing plugins: radio, podcasts')),
      para(text('Open points: private repo access, Enabling Plugins.')),
      para(text('Plugins need a review first.')),
    );
    const found = findMentions(d, 'Plugins');
    expect(found.map((m) => m.match)).toEqual(['Plugins', 'Plugins']);
    expect(found.map((m) => m.confidence)).toEqual([3, 2]); // mid-sentence capital beats a sentence start
  });

  it('leaves out addresses: a URL, a path, an email', () => {
    const d = doc(para(text('Docs at https://example.com/docs/plugins/index, the docs/plugins/v2 folder, plugins@example.com, and plugins/themes.')));
    expect(findMentions(d, 'plugins').map((m) => `${m.match}${m.after.slice(0, 7)}`)).toEqual(['plugins/themes']);
  });

  it('skips a transcript speaker label and trusts a transcript line less', () => {
    const turn = (who: string, said: string): Node => para(text('15:43 '), text(`${who}:`, [{ type: 'bold' }]), text(` ${said}`));
    const d = doc({ type: 'meetingRecording', attrs: {}, content: [turn('Maya Chen', 'Okay, where do I put it, in plugins?'), turn('Others', 'Ask Maya Chen first.')] });
    const found = findMentions(d, 'Maya Chen');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ before: '15:43 Others: Ask ', confidence: 2 });
    expect(findMentions(d, 'Plugins')).toEqual([]); // lower case, one-word title
  });

  it('shows the same words once, with every place they come back', () => {
    const d = doc(para(text('Call Sam Lee about the fence.')), para(text('Call Sam Lee about the fence.')), para(text('Sam Lee owes us one.')));
    const found = findMentions(d, 'Sam Lee');
    expect(found.map((m) => m.occurrences)).toEqual([[0, 1], [2]]);
    expect(mentionKey(found[0])).toBe('Call Sam Lee about the fence.');
  });
});

describe('linkMention', () => {
  const target = { id: 'o1', label: 'Ada Lovelace' };

  it('turns the chosen mention into a link and keeps the text and marks around it', () => {
    const d = doc(para(text('ada lovelace met Ada Lovelace today', [{ type: 'bold' }])));
    const next = linkMention(d, 'Ada Lovelace', 1, target)!;
    expect(next.content![0].content).toEqual([
      text('ada lovelace met ', [{ type: 'bold' }]),
      { type: 'wikilink', attrs: { targetId: 'o1', label: 'Ada Lovelace' } },
      text(' today', [{ type: 'bold' }]),
    ]);
    expect(d.content![0].content).toHaveLength(1); // the original is untouched
    expect(findMentions(next, 'Ada Lovelace').map((m) => m.match)).toEqual(['ada lovelace']);
  });

  it('links a mention that is the whole text, deep in a list', () => {
    const d = doc({ type: 'bulletList', content: [{ type: 'listItem', content: [para(text('Ada Lovelace'))] }] });
    const next = linkMention(d, 'Ada Lovelace', 0, target)!;
    expect(next.content![0].content![0].content![0].content).toEqual([{ type: 'wikilink', attrs: { targetId: 'o1', label: 'Ada Lovelace' } }]);
  });

  it('gives null when that mention is gone', () => {
    expect(linkMention(doc(para(text('Ada Lovelace'))), 'Ada Lovelace', 1, target)).toBeNull();
  });

  it('links several mentions in one go, counting only the ones that count', () => {
    const d = doc(para(text('See https://example.com/ada lovelace, then Ada Lovelace and Ada Lovelace again.')));
    const next = linkMentions(d, 'Ada Lovelace', [0, 1, 2], target)!;
    expect(next.content![0].content!.filter((n) => n.type === 'wikilink')).toHaveLength(2);
    expect(findMentions(next, 'Ada Lovelace')).toEqual([]);
    expect(linkMentions(d, 'Ada Lovelace', [7], target)).toBeNull();
  });
});
