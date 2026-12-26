import { describe, it, expect, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import { createSlashCommand } from './SlashCommand';
import { SLASH_ITEMS } from '../../lib/editor/slashItems';

function makeEditor() {
  return new Editor({
    extensions: [...richDocExtensions('p'), createSlashCommand()],
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] },
  });
}

describe('SlashCommand extension', () => {
  it('registers a named extension with a suggestion plugin', () => {
    const ext = createSlashCommand();
    expect(ext.name).toBe('slashCommand');
    const editor = makeEditor();
    // The suggestion plugin is added to the editor state.
    expect(editor.state.plugins.length).toBeGreaterThan(0);
    editor.destroy();
  });

  it('runs the chosen slash item command at the caret (Heading 1)', () => {
    const editor = makeEditor();
    // Simulate selecting the "Heading 1" item: delete the typed "/h" range and run.
    const heading1 = SLASH_ITEMS.find((i) => i.key === 'heading1')!;
    editor.commands.setTextSelection(editor.state.selection.from);
    heading1.run(editor);
    const json = editor.getJSON() as { content?: { type: string; attrs?: { level?: number } }[] };
    expect(json.content?.[0]?.type).toBe('heading');
    expect(json.content?.[0]?.attrs?.level).toBe(1);
    editor.destroy();
  });

  it('↵ with no block matching is a new line, not a key lost', async () => {
    const editor = makeEditor();
    const lines = () => editor.state.doc.childCount;
    const enter = () => editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Enter' })));
    editor.chain().setTextSelection(3).insertContent(' /zzz').run();
    await vi.waitFor(() => expect(document.querySelector('.doc-suggestion-floating')).not.toBeNull());
    const before = lines();
    enter();
    expect(lines()).toBe(before + 1);
    editor.destroy();
  });

  it('inserts a queryEmbed node when the Query item runs', () => {
    const editor = makeEditor();
    const queryItem = SLASH_ITEMS.find((i) => i.key === 'queryEmbed')!;
    queryItem.run(editor);
    const json = editor.getJSON() as { content?: { type: string }[] };
    expect(json.content?.some((n) => n.type === 'queryEmbed')).toBe(true);
    editor.destroy();
  });
});
