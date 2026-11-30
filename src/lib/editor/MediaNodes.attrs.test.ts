import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';

let editor: Editor;
afterEach(() => editor?.destroy());

describe('media node attrs', () => {
  it('image and audio note carry an optional name and description', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [
      { type: 'image', attrs: { attachmentId: 'a', title: 'Whiteboard', caption: 'Q3 plan' } },
      { type: 'audioNote', attrs: { attachmentId: 'b' } },
    ] } });
    const [img, audio] = editor.getJSON().content!;
    expect(img.attrs).toMatchObject({ title: 'Whiteboard', caption: 'Q3 plan' });
    expect(audio.attrs).toMatchObject({ title: '', caption: '' });
  });
});
