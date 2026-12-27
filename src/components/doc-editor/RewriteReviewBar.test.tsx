import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import { RewriteReviewMarks } from '../../lib/editor/rewriteReview';
import { applyRewrite, selectedText } from '../../lib/ai/rewrite';
import { RewriteReviewBar } from './RewriteReviewBar';

let editor: Editor;
afterEach(() => editor?.destroy());

function setup(before: string, after: string, onAgain = vi.fn()) {
  editor = new Editor({ extensions: [...richDocExtensions('p'), RewriteReviewMarks], content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: before }] }] } });
  // jsdom lays nothing out.
  editor.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 });
  render(<RewriteReviewBar editor={editor} container={{ current: document.body }} onAgain={onAgain} />);
  expect(screen.queryByRole('group', { name: 'The rewrite' })).toBeNull();
  editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
  act(() => { applyRewrite(editor, selectedText(editor), after); });
  return { onAgain };
}
const button = (name: RegExp) => screen.getByRole('button', { name });

describe('RewriteReviewBar', () => {
  it('names the facts left out and the new ones', () => {
    setup('Retention went from 38% to 41% after the new email.', 'Retention rose 3% after the new email.');
    expect(screen.getByRole('status')).toHaveTextContent('Left out 38%, 41% New 3%');
  });

  it('counts the facts past the first four', () => {
    setup('We sold 20 on Monday, 30, 40, 50, 60 and 70 after that in the shop.', 'We sold some on Monday, and more after that in the shop.');
    expect(screen.getByRole('status')).toHaveTextContent('Left out 20, 30, 40, 50 and 2 more');
  });

  it('Undo puts the text back, Keep leaves it, and either closes the bar', () => {
    setup('Take two tablets a day.', 'Take two a day.');
    expect(screen.getByRole('status')).toHaveTextContent('Rewritten');
    fireEvent.click(button(/^Undo/));
    expect(editor.getText()).toBe('Take two tablets a day.');
    expect(screen.queryByRole('group', { name: 'The rewrite' })).toBeNull();
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    act(() => { applyRewrite(editor, selectedText(editor), 'Two a day.'); });
    fireEvent.click(button(/^Keep/));
    expect(editor.getText()).toBe('Two a day.');
    expect(screen.queryByRole('group', { name: 'The rewrite' })).toBeNull();
  });

  it('Esc on the bar keeps the text', () => {
    setup('Take two tablets a day.', 'Take two a day.');
    fireEvent.keyDown(button(/^Undo/), { key: 'Escape' });
    expect(editor.getText()).toBe('Take two a day.');
    expect(screen.queryByRole('group', { name: 'The rewrite' })).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement(); // still there for the next one
  });

  it('Again asks for another rewrite of it', () => {
    const { onAgain } = setup('Take two tablets a day.', 'Take two a day.');
    fireEvent.click(button(/^Again/));
    expect(onAgain).toHaveBeenCalled();
  });

  it('says when nothing changed, with nothing to undo', () => {
    setup('All good here.', 'All good here.');
    expect(screen.getByRole('status')).toHaveTextContent('Nothing to change');
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    fireEvent.click(button(/^Close/));
    expect(screen.queryByRole('group', { name: 'The rewrite' })).toBeNull();
  });
});
