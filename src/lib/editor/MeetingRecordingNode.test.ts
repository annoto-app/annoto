// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { richDocExtensions } from './extensions';

let editor: Editor;
afterEach(() => editor?.destroy());

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('meeting recording node', () => {
  it('keeps the audio, the raw lines, the summary and the transcript paragraphs', () => {
    const attrs = {
      recordingId: 'r1', attachmentId: 'att1', title: 'Sync', duration: 61, peaks: null, startedAt: '2026-10-19T08:00:00.000Z',
      lines: [{ source: 'mic', text: 'Hi.', at: 0 }], summary: 'The release moves to Friday.', moments: [{ at: '00:10', title: 'Release', line: 'A venerdì.' }],
    };
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [p('My notes'), { type: 'meetingRecording', attrs, content: [p('10:00 You: Hi.')] }] } });
    const block = editor.getJSON().content!.find((n) => n.type === 'meetingRecording')!;
    expect(block.attrs).toMatchObject(attrs);
    const turn = block.content?.[0] as { content?: { text?: string }[] } | undefined;
    expect(turn?.content?.[0]?.text).toBe('10:00 You: Hi.');
  });

  it('pasting copied transcript lines gives plain lines, not a second recording', () => {
    const attrs = { recordingId: 'r1', attachmentId: 'att1', lines: [], summary: 'S.' };
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [
      { type: 'meetingRecording', attrs, content: [p('10:00 You: Hi.'), p('10:01 Others: Here we are.')] },
      { type: 'paragraph' },
    ] } });
    const { doc } = editor.state;
    const block = doc.firstChild!;
    // Copy from inside the first turn to inside the second, as a drag selection does.
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, 3, block.nodeSize - 4)));
    const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
    const empty = block.nodeSize + 1;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, empty)));
    editor.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);
    const recordings = editor.getJSON().content!.filter((n) => n.type === 'meetingRecording');
    expect(recordings).toHaveLength(1);
    expect(editor.getText()).toContain('Here we are');
  });
});
