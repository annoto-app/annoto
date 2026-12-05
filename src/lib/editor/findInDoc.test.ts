// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DueDate } from './DueDateNode';
import { FindInDoc, findMatches, findState, matchFrom, replaceAll, replaceCurrent, setFind } from './findInDoc';

const text = (t: string, marks?: { type: string }[]) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const para = (...content: object[]) => ({ type: 'paragraph', content });
const editorWith = (...paras: object[]) =>
  new Editor({ extensions: [StarterKit, DueDate, FindInDoc], content: { type: 'doc', content: paras } });
const found = (editor: Editor) => findState(editor.state).matches.map((m) => editor.state.doc.textBetween(m.from, m.to));

describe('findMatches', () => {
  it('finds every match, ignoring case, across bold and plain text', () => {
    const editor = editorWith(para(text('Harbor '), text('har', [{ type: 'bold' }]), text('bor and HARBOR')), para(text('No match')));
    const matches = findMatches(editor.state.doc, 'harbor');
    expect(matches.map((m) => editor.state.doc.textBetween(m.from, m.to))).toEqual(['Harbor', 'harbor', 'HARBOR']);
  });

  it('never matches across a chip or from one paragraph into the next', () => {
    const editor = editorWith(
      para(text('due'), { type: 'dueDate', attrs: { date: '2026-03-02', label: 'Mar 2' } }, text('date')),
      para(text('end of')),
      para(text('line')),
    );
    expect(findMatches(editor.state.doc, 'duedate')).toEqual([]);
    expect(findMatches(editor.state.doc, 'ofline')).toEqual([]);
    expect(findMatches(editor.state.doc, 'date')).toHaveLength(1);
  });

  it('keeps positions right after a letter whose lowercase is longer', () => {
    const editor = editorWith(para(text('İstanbul plan')));
    const [m] = findMatches(editor.state.doc, 'plan');
    expect(editor.state.doc.textBetween(m.from, m.to)).toBe('plan');
  });

  it('finds nothing for an empty query', () => {
    expect(findMatches(editorWith(para(text('Harbor'))).state.doc, '')).toEqual([]);
  });

  it('starts from the first match after a position, else the first', () => {
    const ms = [{ from: 1, to: 3 }, { from: 10, to: 12 }];
    expect(matchFrom(ms, 5)).toBe(1);
    expect(matchFrom(ms, 20)).toBe(0);
  });
});

describe('FindInDoc', () => {
  it('highlights the matches and marks the current one', () => {
    const editor = editorWith(para(text('one fish, two fish')));
    setFind(editor, { query: 'fish' });
    setFind(editor, { current: 1 });
    const marks = [...editor.view.dom.querySelectorAll('.find-match')];
    expect(marks.map((m) => m.textContent)).toEqual(['fish', 'fish']);
    expect(marks[1].classList).toContain('find-match--current');
  });

  it('follows edits: a new match appears, the current one stays in range', () => {
    const editor = editorWith(para(text('fish')));
    setFind(editor, { query: 'fish' });
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' fish');
    expect(found(editor)).toEqual(['fish', 'fish']);
    editor.commands.setContent({ type: 'doc', content: [para(text('none'))] });
    expect(findState(editor.state)).toMatchObject({ matches: [], current: 0 });
  });

  it('Replace swaps the current match and moves on, even when the new text holds the query', () => {
    const editor = editorWith(para(text('cat and cat')));
    setFind(editor, { query: 'cat' });
    replaceCurrent(editor, 'cats');
    expect(editor.getText()).toBe('cats and cat');
    const { matches, current } = findState(editor.state);
    expect(matches[current].from).toBeGreaterThan(5); // the second cat, not the new "cats"
  });

  it('Replace all swaps every match in one step Undo takes back', () => {
    const editor = editorWith(para(text('Cat, cat, '), text('cat', [{ type: 'bold' }])));
    setFind(editor, { query: 'cat' });
    replaceAll(editor, 'dog');
    expect(editor.getText()).toBe('dog, dog, dog');
    expect(editor.getHTML()).toContain('<strong>dog</strong>');
    editor.commands.undo();
    expect(editor.getText()).toBe('Cat, cat, cat');
  });
});
