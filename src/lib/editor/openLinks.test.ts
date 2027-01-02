// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { openExternal } from '../openExternal';

vi.mock('../openExternal', () => ({ openExternal: vi.fn() }));
beforeEach(() => vi.mocked(openExternal).mockClear());

const linkTo = (href: string) => ({ type: 'paragraph', content: [{ type: 'text', text: 'timetable', marks: [{ type: 'link', attrs: { href } }] }] });
const editorWith = (href: string) => new Editor({ extensions: richDocExtensions('Type'), content: { type: 'doc', content: [linkTo(href)] } });
function click(editor: Editor, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  editor.view.dom.querySelector('a')!.dispatchEvent(event);
  return event;
}

describe('a link in a note', () => {
  it('opens on a click, once', () => {
    const event = click(editorWith('https://example.com/trains'));
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://example.com/trains');
    expect(event.defaultPrevented).toBe(true);
  });

  it('opens where the note is only read, as in an old version', () => {
    const editor = editorWith('mailto:info@example.com');
    editor.setEditable(false);
    click(editor);
    expect(openExternal).toHaveBeenCalledWith('mailto:info@example.com');
  });

  it('does not open while its words are being selected, nor twice on a double-click', () => {
    const editor = editorWith('https://example.com');
    editor.view.dom.querySelector('a')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
    click(editor, { clientX: 60, clientY: 10 });
    click(editor, { clientX: 10, clientY: 10, shiftKey: true });
    expect(openExternal).not.toHaveBeenCalled();
    click(editor, { clientX: 11, clientY: 10, detail: 1 });
    click(editor, { clientX: 11, clientY: 10, detail: 2 });
    expect(openExternal).toHaveBeenCalledOnce();
  });

  it('opens only web, mail and phone addresses', () => {
    for (const href of ['docs/plan.md', 'file:///etc/hosts', 'ftp://example.com/a']) {
      const editor = editorWith(href);
      if (editor.view.dom.querySelector('a')) expect(click(editor).defaultPrevented, href).toBe(true);
    }
    expect(openExternal).not.toHaveBeenCalled();
  });
});
