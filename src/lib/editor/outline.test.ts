import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { richDocExtensions } from './extensions';
import { docOutline } from './outline';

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
