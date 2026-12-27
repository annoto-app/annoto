import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import { SelectionBarTools } from './SelectionBar';
import { linkSelectionToObject } from '../../lib/editor/linkSelection';

let editor: Editor;
function setup(text = 'hello world') {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });
  editor.commands.setTextSelection({ from: 1, to: 6 }); // "hello"
  render(<SelectionBarTools editor={editor} onRewrite={() => {}} />);
}
afterEach(() => editor?.destroy());

describe('SelectionBarTools', () => {
  it('toggles marks on the selection and reflects the active state', () => {
    setup();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Bold' }));
    expect(editor.isActive('bold')).toBe(true);
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Highlight' }));
    expect(editor.isActive('highlight')).toBe(true);
  });

  it('sets a web link from the inline URL field, adding https://', () => {
    setup();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Link' }));
    const input = screen.getByRole('textbox', { name: 'Link URL' });
    fireEvent.change(input, { target: { value: 'annoto.app' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(editor.getAttributes('link').href).toBe('https://annoto.app');
  });

  it('turns the selection into a [[ query for the object picker', () => {
    setup();
    linkSelectionToObject(editor);
    expect(editor.getText()).toBe('[[hello world');
  });
});

describe('SelectionBar', () => {
  it('leaving the note right after selecting text throws nothing (the bar repositions after a delay)', async () => {
    const { DocEditor } = await import('./DocEditor');
    const view = render(<DocEditor objectId="o1" doc={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] }] }} onChange={() => {}} />);
    await screen.findByText('hello world');
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    pm.editor.commands.setTextSelection({ from: 1, to: 6 });
    fireEvent.focus(pm); // the bar answers a focus a moment later, with a timer nothing clears
    view.unmount();
    await new Promise((r) => setTimeout(r)); // closing places the bar once more, at once: the window is still there
    // The delayed reposition can fire after the window (or jsdom) is gone: no DOMRect, no getComputedStyle.
    vi.stubGlobal('DOMRect', undefined);
    const computedStyle = vi.spyOn(document.defaultView!, 'getComputedStyle').mockImplementation(() => {
      throw new TypeError('getComputedStyle is not a function');
    });
    try {
      await new Promise((r) => setTimeout(r, 400)); // past the bubble menu's 250ms update delay
      expect(computedStyle).not.toHaveBeenCalled(); // the bar of a closed note is never placed again
    } finally {
      computedStyle.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
