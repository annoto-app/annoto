// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../extensions';
import { NEW_BLOCK } from './BlockNodes';
import { docPlainText, extractTodos } from '../doc';
import { isBlankDoc } from '../template';
import type { ProseMirrorJSON } from '../../../types/domain';

const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
const editorWith = (content: ProseMirrorJSON) => new Editor({ extensions: richDocExtensions('p'), content });

describe('note block nodes', () => {
  it('keeps every block and its attrs through the editor (JSON round-trip)', () => {
    const base = NEW_BLOCK.decision();
    const decision = { ...base, attrs: { ...base.attrs, chosen: 'a', why: 'Clear' } as Record<string, unknown> };
    const tracker = { type: 'tracker', attrs: { name: 'Water', icon: 'drop', color: 'blue', value: 3, goal: 8 } };
    const link = { type: 'linkPreview', attrs: { url: 'https://x.dev/', title: 'X', desc: '', icon: 'globe', color: 'blue' } };
    const out = editorWith(doc(NEW_BLOCK.checklist(), decision, tracker, link)).getJSON();
    expect(out.content?.map((n) => n.type).slice(0, 4)).toEqual(['checklist', 'decision', 'tracker', 'linkPreview']); // + StarterKit's trailing paragraph
    expect(out.content?.[1].attrs).toMatchObject({ chosen: 'a', why: 'Clear', options: decision.attrs.options });
    expect(out.content?.[2].attrs).toMatchObject({ value: 3, goal: 8, name: 'Water' });
  });

  it('survives HTML (copy / paste) with its data', () => {
    const tracker = { type: 'tracker', attrs: { name: 'Pages', icon: 'book', color: 'amber', value: 6, goal: 6 } };
    const html = editorWith(doc(tracker)).getHTML();
    const back = new Editor({ extensions: richDocExtensions('p'), content: html }).getJSON();
    expect(back.content?.[0]).toMatchObject({ type: 'tracker', attrs: { name: 'Pages', value: 6, goal: 6 } });
  });

  it("a checklist's todos are real tasks", () => {
    const cl = NEW_BLOCK.checklist();
    cl.content![0].content = [{ type: 'taskItem', attrs: { id: 't1', state: 'open' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Pack' }] }] }];
    expect(extractTodos(doc(cl)).map((t) => t.text)).toEqual(['Pack']);
  });

  it('counts block content as text, so a note holding only a block is not blank', () => {
    const d = doc(NEW_BLOCK.tracker());
    expect(docPlainText(d)).toContain('New tracker');
    expect(isBlankDoc(d, null)).toBe(false);
  });
});

describe('checklist keyboard', () => {
  it('Enter on an empty last item leaves the checklist for a paragraph below it', async () => {
    const { TextSelection } = await import('@tiptap/pm/state');
    const todo = (text: string) => ({ type: 'taskItem', attrs: { id: text || 'e', state: 'open' }, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
    const ed = editorWith(doc({ type: 'checklist', attrs: { name: 'L' }, content: [{ type: 'taskList', content: [todo('First'), todo('')] }] }));
    let emptyPos = -1;
    ed.state.doc.descendants((n, pos) => { if (n.type.name === 'taskItem' && n.textContent === '') emptyPos = pos; });
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, emptyPos + 2)));
    ed.commands.keyboardShortcut('Enter');
    ed.commands.insertContent('After');
    const out = ed.getJSON().content!;
    expect(out[0].type).toBe('checklist');
    expect(extractTodos({ type: 'doc', content: [out[0]] }).map((t) => t.text)).toEqual(['First']);
    expect(out[1]).toMatchObject({ type: 'paragraph', content: [{ type: 'text', text: 'After' }] });
  });
});
