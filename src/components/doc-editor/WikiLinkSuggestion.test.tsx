import { describe, it, expect, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import { createWikiLinkSuggestion, insertWikiLink, createTypeOptions } from './WikiLinkSuggestion';
import type { ObjectType } from '../../types/domain';

describe('WikiLinkSuggestion extension', () => {
  it('registers a named extension', () => {
    const ext = createWikiLinkSuggestion({ onSearchObjects: async () => [], onCreateObject: async () => '', getCreateTypes: () => [] });
    expect(ext.name).toBe('wikilinkSuggestion');
    expect((ext.options as { suggestion: { char: string } }).suggestion.char).toBe('[[');
  });

  it('takes a trigger char and name so a second instance can run on `@` alongside the `[[` one', () => {
    const ext = createWikiLinkSuggestion({
      char: '@',
      name: 'atLinkSuggestion',
      onSearchObjects: async () => [],
      onCreateObject: async () => '', getCreateTypes: () => [],
    });
    expect(ext.name).toBe('atLinkSuggestion');
    const opts = ext.options as { suggestion: { char: string; pluginKey: unknown } };
    expect(opts.suggestion.char).toBe('@');
    // Distinct PluginKey — two Suggestion plugins sharing one key cannot coexist.
    const base = createWikiLinkSuggestion({ onSearchObjects: async () => [], onCreateObject: async () => '', getCreateTypes: () => [] });
    expect(opts.suggestion.pluginKey).not.toBe(
      (base.options as { suggestion: { pluginKey: unknown } }).suggestion.pluginKey,
    );
  });

  it('insertWikiLink replaces the given range with a wikilink node', () => {
    // Use a plain doc editor (no suggestion plugin) so inserting "[[" text does
    // not activate a Suggestion lifecycle that needs a mounted view.
    const editor = new Editor({
      extensions: richDocExtensions('p'),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi [[Tar' }] }] },
    });
    // "hi [[Tar" → positions: 1 'h' 2 'i' 3 ' ' 4 '[' 5 '[' 6 'T' 7 'a' 8 'r' 9 caret
    const from = 4; // the first "["
    const to = editor.state.doc.content.size - 1; // end of textblock content
    insertWikiLink(editor, { from, to }, 'target-id-1', 'Target');
    const json = editor.getJSON() as {
      content?: { content?: { type: string; attrs?: { targetId?: string } }[] }[];
    };
    const inline = json.content?.[0]?.content ?? [];
    const link = inline.find((n) => n.type === 'wikilink');
    expect(link).toBeDefined();
    expect(link?.attrs?.targetId).toBe('target-id-1');
    editor.destroy();
  });

  it('forwards the query to the injected search callback via items', async () => {
    const onSearchObjects = vi.fn(async () => []);
    const ext = createWikiLinkSuggestion({ onSearchObjects, onCreateObject: async () => '', getCreateTypes: () => [] });
    // The suggestion options live on the extension; assert the search is wired
    // by invoking the items() resolver through the configured options.
    const opts = ext.options as { suggestion: { items: (p: { query: string; editor: unknown }) => Promise<unknown[]> } };
    await opts.suggestion.items({ query: 'foo', editor: {} });
    expect(onSearchObjects).toHaveBeenCalledWith('foo');
  });
});

describe('createTypeOptions', () => {
  const type = (id: string, name: string): ObjectType => ({
    id, name, icon: null, color: null, isBuiltin: false, properties: [], createdAt: '', updatedAt: '',
  });

  it('puts the Page type first so Enter keeps creating a plain page', () => {
    const types = [type('t-project', 'Project'), type('t-page', 'Page'), type('t-person', 'Person')];
    expect(createTypeOptions(types, 't-page', null).map((t) => t.id)).toEqual(['t-page', 't-project', 't-person']);
  });

  it('drops the Daily Note type — daily notes are keyed by date, not created by title', () => {
    const types = [type('t-page', 'Page'), type('t-daily', 'Daily Note')];
    expect(createTypeOptions(types, 't-page', 't-daily').map((t) => t.id)).toEqual(['t-page']);
  });

  it('caps the list so the menu cannot grow unbounded with custom types', () => {
    const types = [type('t-page', 'Page'), ...Array.from({ length: 20 }, (_, i) => type(`t${i}`, `T${i}`))];
    expect(createTypeOptions(types, 't-page', null)).toHaveLength(6);
  });
});
