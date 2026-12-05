// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { takePendingFile } from '../media/pending';

let editor: Editor;
afterEach(() => editor?.destroy());

function setup() {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] } });
  editor.commands.setTextSelection(3);
  return editor;
}
const pasteFiles = (files: File[]) =>
  editor.view.someProp('handlePaste', (f) => f(editor.view, { clipboardData: { files, getData: () => '' } } as unknown as ClipboardEvent, null as never));

describe('media nodes', () => {
  it('pasting an image file inserts an image block that carries the file until it is saved', () => {
    setup();
    const file = new File(['x'], 'shot.png', { type: 'image/png' });
    expect(pasteFiles([file])).toBe(true);
    const img = editor.getJSON().content!.find((n) => n.type === 'image')!;
    expect(img.attrs).toMatchObject({ attachmentId: null });
    expect(takePendingFile(img.attrs!.pendingId as string)).toBe(file);
    expect(takePendingFile(img.attrs!.pendingId as string)).toBeUndefined(); // handed over once
  });

  it('pasting an audio file inserts an audio note', () => {
    setup();
    pasteFiles([new File(['x'], 'memo.m4a', { type: 'audio/mp4' })]);
    expect(editor.getJSON().content!.map((n) => n.type)).toContain('audioNote');
  });

  it('leaves other pastes to the editor', () => {
    setup();
    expect(pasteFiles([new File(['x'], 'a.pdf', { type: 'application/pdf' })])).toBeFalsy();
    expect(pasteFiles([])).toBeFalsy();
  });
});
