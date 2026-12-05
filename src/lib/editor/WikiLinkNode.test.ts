import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import { WikiLink } from './WikiLinkNode';

describe('WikiLink node', () => {
  it('is an inline atomic node named wikilink', () => {
    expect(WikiLink.name).toBe('wikilink');
    const cfg = WikiLink.config as { group?: string; inline?: boolean; atom?: boolean };
    expect(cfg.group).toBe('inline');
    expect(cfg.inline).toBe(true);
    expect(cfg.atom).toBe(true);
  });

  it('reads its target and label back from the HTML it writes (copy and paste keep the link)', () => {
    const schema = getSchema([StarterKit, WikiLink]);
    const el = document.createElement('div');
    el.innerHTML = '<p>See <span data-wikilink="" data-target-id="obj-1" class="wikilink">Launch plan</span></p>';
    const doc = PMDOMParser.fromSchema(schema).parse(el).toJSON() as { content: { content: { type: string; attrs?: unknown }[] }[] };
    const link = doc.content[0].content.find((n) => n.type === 'wikilink');
    expect(link?.attrs).toEqual({ targetId: 'obj-1', label: 'Launch plan' });
  });
});
