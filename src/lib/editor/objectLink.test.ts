// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import { WikiLink } from './WikiLinkNode';
import { copyObjectLink, objectLink } from './objectLink';

describe('objectLink', () => {
  it('is a [[wikilink]] as text and a link chip as HTML', () => {
    expect(objectLink('obj-1', 'Launch plan')).toEqual({
      text: '[[Launch plan]]',
      html: '<span data-wikilink="" data-target-id="obj-1" class="wikilink">Launch plan</span>',
    });
  });

  it('names an untitled object Untitled', () => {
    expect(objectLink('obj-1', '').text).toBe('[[Untitled]]');
  });

  it('escapes the title and id in the HTML', () => {
    const { html } = objectLink('a"b', '<b>Tom & Jerry</b>');
    expect(html).toBe('<span data-wikilink="" data-target-id="a&quot;b" class="wikilink">&lt;b&gt;Tom &amp; Jerry&lt;/b&gt;</span>');
  });

  it('pastes into a note as a link to the object', () => {
    const schema = getSchema([StarterKit, WikiLink]);
    const el = document.createElement('div');
    el.innerHTML = `<p>${objectLink('obj-1', 'Q4 <review>').html}</p>`;
    const doc = PMDOMParser.fromSchema(schema).parse(el).toJSON() as { content: { content: { type: string; attrs?: unknown }[] }[] };
    expect(doc.content[0].content[0]).toEqual({ type: 'wikilink', attrs: { targetId: 'obj-1', label: 'Q4 <review>', alias: null } });
  });
});

describe('copyObjectLink', () => {
  it('writes both the text and the HTML when the clipboard takes rich content', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    class FakeItem { data: Record<string, Blob>; constructor(data: Record<string, Blob>) { this.data = data; } }
    await copyObjectLink('obj-1', 'Plan', { write, writeText: vi.fn() } as unknown as Clipboard, FakeItem as unknown as typeof ClipboardItem);
    const [[items]] = write.mock.calls as [[FakeItem[]]];
    expect(Object.keys(items[0].data)).toEqual(['text/plain', 'text/html']);
    expect(await items[0].data['text/plain'].text()).toBe('[[Plan]]');
  });

  it('falls back to plain text where rich content is not available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    await copyObjectLink('obj-1', 'Plan', { writeText } as unknown as Clipboard, undefined);
    expect(writeText).toHaveBeenCalledWith('[[Plan]]');
  });
});
