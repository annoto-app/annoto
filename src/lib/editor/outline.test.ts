import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { richDocExtensions } from './extensions';
import { docOutline, mapLines } from './outline';

const schema = getSchema(richDocExtensions('p'));
const text = (t: string) => ({ type: 'text', text: t });
const heading = (level: number, ...content: unknown[]) => ({ type: 'heading', attrs: { level }, content });
const para = (t: string) => ({ type: 'paragraph', content: [text(t)] });
const doc = (...content: unknown[]) => PMNode.fromJSON(schema, { type: 'doc', content });

describe('docOutline', () => {
  it('lists headings in order with their level and position', () => {
    const d = doc(heading(1, text('Plan')), para('intro'), heading(2, text('Goals')), heading(3, text('Later')));
    const out = docOutline(d);
    expect(out.map((h) => [h.level, h.text])).toEqual([[1, 'Plan'], [2, 'Goals'], [3, 'Later']]);
    for (const h of out) expect(d.nodeAt(h.pos)?.type.name).toBe('heading');
  });

  it('reads a link chip as its label and joins marked text', () => {
    const d = doc(heading(2, text('Notes on '), { type: 'wikilink', attrs: { targetId: 'o1', label: 'Ada Lovelace' } }, { type: 'text', text: ' today', marks: [{ type: 'bold' }] }));
    expect(docOutline(d).map((h) => h.text)).toEqual(['Notes on Ada Lovelace today']);
  });

  it('leaves out an empty heading and finds one inside a quote', () => {
    const d = doc(heading(2), { type: 'blockquote', content: [heading(3, text('Quoted'))] }, para('Heading words in a paragraph'));
    expect(docOutline(d).map((h) => h.text)).toEqual(['Quoted']);
  });
});

describe('mapLines', () => {
  const list = (...items: string[]) => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [para(t)] })) });
  const drawn = (d: PMNode, max = 100) => mapLines(d, docOutline(d), max).map((l) => `${l.heading ? 'H' : '-'}${l.section}`);

  it('draws one line per block, one per list item, each under its heading', () => {
    const d = doc(para('intro'), heading(2, text('Goals')), para('a'), list('x', 'y'), heading(2, text('Budget')), para('b'));
    expect(drawn(d)).toEqual(['--1', 'H0', '-0', '-0', '-0', 'H1', '-1']);
    const item = mapLines(d, docOutline(d), 100)[4];
    expect(d.nodeAt(item.pos)?.textContent).toBe('y');
  });

  it('counts a heading inside a quote, and none for an empty one', () => {
    const d = doc(heading(2), { type: 'blockquote', content: [heading(3, text('Quoted')), para('q')] }, para('after'));
    expect(drawn(d)).toEqual(['--1', 'H0', '-0']);
  });

  it('keeps every heading of a long note, and thins the rest out evenly', () => {
    const d = doc(heading(1, text('Long')), ...Array.from({ length: 90 }, (_, i) => para(`p${i}`)), heading(1, text('Short')), ...Array.from({ length: 10 }, (_, i) => para(`s${i}`)));
    const lines = drawn(d, 22);
    expect(lines).toHaveLength(22);
    expect([lines.filter((l) => l === '-0').length, lines.filter((l) => l === '-1').length]).toEqual([18, 2]);
  });
});
