// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';

describe('editor extensions', () => {

  describe('richDocExtensions', () => {
    it('returns a non-empty array', () => {
      expect(richDocExtensions('p').length).toBeGreaterThan(0);
    });

    it('resolves a schema with the real block nodes enabled', () => {
      // StarterKit nests its child extensions, so assert against the resolved
      // ProseMirror schema (which reflects every enabled node) rather than the
      // top-level extension names.
      const editor = new Editor({ extensions: richDocExtensions('p') });
      const nodes = Object.keys(editor.schema.nodes);
      for (const name of [
        'heading',
        'bulletList',
        'orderedList',
        'listItem',
        'taskList',
        'taskItem',
        'blockquote',
        'horizontalRule',
        'codeBlock',
        'wikilink',
        'queryEmbed',
        'objectEmbed',
        'dueDate',
      ]) {
        expect(nodes).toContain(name);
      }
      editor.destroy();
    });

    it('includes the WikiLink and TaskList extensions at the top level', () => {
      const names = richDocExtensions('p').map((e) => e.name);
      expect(names).toContain('wikilink');
      expect(names).toContain('taskList');
      expect(names).toContain('taskItem');
    });
  });
});
