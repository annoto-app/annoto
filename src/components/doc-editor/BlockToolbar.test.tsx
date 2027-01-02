import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { DocEditor } from './DocEditor';

const item = (text: string) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const list: ProseMirrorJSON = { type: 'doc', content: [{ type: 'bulletList', content: [item('one'), item('two'), item('three')] }] };

/** Esc on the list → block mode → Turn into → `label`. */
async function turnListInto(label: string): Promise<ProseMirrorJSON> {
  render(<DocEditor objectId="o1" doc={list} onChange={() => {}} />);
  await screen.findByText('one');
  const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
  pm.editor.commands.setTextSelection(3);
  fireEvent.keyDown(pm, { key: 'Escape' });
  fireEvent.mouseDown(await screen.findByRole('button', { name: 'Turn into' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${label}`) }));
  return pm.editor.getJSON() as ProseMirrorJSON;
}

const texts = (doc: ProseMirrorJSON, type: string): string[] => {
  const out: string[] = [];
  const walk = (n: ProseMirrorJSON) => {
    if (n.type === type) out.push((n.content ?? []).map((c) => c.text ?? '').join(''));
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
};

// The editor keeps an empty paragraph at the end of the doc; it is not part of the block.
const blocks = (doc: ProseMirrorJSON): string[] => (doc.content ?? []).filter((n) => n.type !== 'paragraph' || n.content).map((n) => n.type);

describe('BlockToolbar — Turn into', () => {
  it('turns every line of a list into headings, not only the first', async () => {
    const doc = await turnListInto('Heading 1');
    expect(blocks(doc)).toEqual(['heading', 'heading', 'heading']);
    expect(texts(doc, 'heading')).toEqual(['one', 'two', 'three']);
  });

  it('turns every line of a list into plain text', async () => {
    const doc = await turnListInto('Text');
    expect(blocks(doc)).toEqual(['paragraph', 'paragraph', 'paragraph']);
  });

  it('turns a list into one quote holding every line', async () => {
    const doc = await turnListInto('Quote');
    expect(blocks(doc)).toEqual(['blockquote']);
    expect(texts(doc, 'paragraph')).toEqual(['one', 'two', 'three', '']);
  });

  it('turns a list into one callout holding every line', async () => {
    const doc = await turnListInto('Callout');
    expect(blocks(doc)).toEqual(['blockquote']);
    expect(doc.content![0].attrs!.callout).toBe('note');
    expect(texts(doc, 'paragraph')).toEqual(['one', 'two', 'three', '']);
  });

  it('turns a bulleted list into a to-do list with every line', async () => {
    const doc = await turnListInto('To-do');
    expect(blocks(doc)).toEqual(['taskList']);
    expect(texts(doc, 'paragraph')).toEqual(['one', 'two', 'three', '']);
  });
});

describe('BlockToolbar — Turn into, single blocks', () => {
  it('a heading becomes a bulleted list', async () => {
    render(<DocEditor objectId="o1" doc={{ type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'title' }] }] }} onChange={() => {}} />);
    await screen.findByText('title');
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    pm.editor.commands.setTextSelection(2);
    fireEvent.keyDown(pm, { key: 'Escape' });
    fireEvent.mouseDown(await screen.findByRole('button', { name: 'Turn into' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Bulleted list/ }));
    expect(blocks(pm.editor.getJSON() as ProseMirrorJSON)).toEqual(['bulletList']);
  });

  it('one undo brings the list back', async () => {
    await turnListInto('Text');
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    pm.editor.commands.undo();
    expect(blocks(pm.editor.getJSON() as ProseMirrorJSON)).toEqual(['bulletList']);
  });
});
