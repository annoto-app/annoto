import { describe, it, expect } from 'vitest';
import { SLASH_ITEMS, BLOCK_SLASH_ITEMS, isSlashGroup, slashMenu, searchSlash, templateSlashItems } from './slashItems';
import { DAILY_TEMPLATES } from './template';

const ctx = { templates: [], inTodo: false };

describe('SLASH_ITEMS', () => {
  it('covers the expected block kinds', () => {
    const keys = SLASH_ITEMS.map((i) => i.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'paragraph', 'heading1', 'heading2', 'heading3', 'bulletList', 'orderedList', 'taskList',
        'blockquote', 'codeBlock', 'horizontalRule', 'queryEmbed', 'objectEmbed',
      ]),
    );
  });

  it('each item has a label, icon and a run function', () => {
    for (const item of [...SLASH_ITEMS, ...BLOCK_SLASH_ITEMS]) {
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.icon).toBeDefined();
      expect(typeof item.run).toBe('function');
    }
  });
});

describe('Dictate', () => {
  it('is found by typing, not listed at the top', () => {
    expect(searchSlash('dict', ctx)[0].key).toBe('dictate');
    expect(searchSlash('voice', ctx).map((i) => i.key)).toEqual(expect.arrayContaining(['dictate', 'audioNote']));
  });
});

describe('slashMenu (top level, empty query)', () => {
  it('is six short entries, groups opening submenus', () => {
    const top = slashMenu({ ...ctx, templates: templateSlashItems(DAILY_TEMPLATES.templates) });
    expect(top.map((e) => e.label)).toEqual(['Text', 'Heading', 'List', 'Block', 'Link object', 'Template']);
    const heading = top.find((e) => e.key === 'group:heading');
    expect(heading && isSlashGroup(heading) && heading.children.map((c) => c.key)).toEqual(['heading1', 'heading2', 'heading3']);
  });

  it('drops the Template group when the type has none', () => {
    expect(slashMenu(ctx).map((e) => e.label)).not.toContain('Template');
  });

  it('offers "Promote to object" only inside a to-do', () => {
    expect(slashMenu(ctx).map((e) => e.key)).not.toContain('promoteTodo');
    expect(slashMenu({ ...ctx, inTodo: true }).map((e) => e.key)).toContain('promoteTodo');
  });

  it('puts note blocks and inserts under Block', () => {
    const block = slashMenu(ctx).find((e) => e.key === 'group:block');
    const keys = block && isSlashGroup(block) ? block.children.map((c) => c.key) : [];
    expect(keys).toEqual(expect.arrayContaining(['block:checklist', 'block:decision', 'block:tracker', 'blockquote', 'codeBlock', 'horizontalRule', 'objectEmbed', 'queryEmbed']));
  });

  it('offers media blocks under Block, findable as photo / voice', () => {
    const block = slashMenu(ctx).find((e) => e.key === 'group:block');
    const keys = block && isSlashGroup(block) ? block.children.map((c) => c.key) : [];
    expect(keys.slice(0, 2)).toEqual(['image', 'audioNote']);
    expect(searchSlash('photo', ctx).map((i) => i.key)).toContain('image');
    expect(searchSlash('voice', ctx).map((i) => i.key)).toContain('audioNote');
  });

  it('offers a table under Block, found as /table or /grid, never inside a table', () => {
    const keys = (c: typeof ctx & { inTable?: boolean }) => {
      const block = slashMenu(c).find((e) => e.key === 'group:block');
      return block && isSlashGroup(block) ? block.children.map((i) => i.key) : [];
    };
    expect(keys(ctx)).toContain('table');
    expect(searchSlash('table', ctx)[0].key).toBe('table');
    expect(searchSlash('grid', ctx).map((i) => i.key)).toContain('table');
    expect(keys({ ...ctx, inTable: true })).not.toContain('table');
    expect(searchSlash('table', { ...ctx, inTable: true }).map((i) => i.key)).not.toContain('table');
  });

  it('offers row, column and header actions only inside a table', () => {
    expect(slashMenu(ctx).map((e) => e.key)).not.toContain('group:table');
    const group = slashMenu({ ...ctx, inTable: true }).find((e) => e.key === 'group:table');
    expect(group && isSlashGroup(group) ? group.children.map((c) => c.key) : []).toEqual([
      'table:rowAbove', 'table:rowBelow', 'table:colLeft', 'table:colRight', 'table:header', 'table:deleteRow', 'table:deleteColumn', 'table:delete',
    ]);
    expect(searchSlash('add row', { ...ctx, inTable: true }).map((i) => i.key)).toEqual(['table:rowAbove', 'table:rowBelow']);
    expect(searchSlash('row below', ctx)).toHaveLength(0);
  });
});

describe('searchSlash (typed query)', () => {
  it('flattens every leaf and matches labels', () => {
    expect(searchSlash('head', ctx).map((i) => i.key)).toEqual(['heading1', 'heading2', 'heading3']);
  });

  it('matches aliases and markdown shortcuts', () => {
    expect(searchSlash('h2', ctx).map((i) => i.key)[0]).toBe('heading2');
    expect(searchSlash('todo', ctx).map((i) => i.key)).toContain('taskList');
    expect(searchSlash('ul', ctx).map((i) => i.key)).toContain('bulletList');
  });

  it('ranks label prefixes before other matches, and trims/ignores case', () => {
    expect(searchSlash('  CHECK ', ctx)[0].key).toBe('block:checklist');
  });

  it('includes templates and contextual items only when available', () => {
    const templates = templateSlashItems(DAILY_TEMPLATES.templates);
    expect(searchSlash('weekly', { ...ctx, templates }).map((i) => i.key)).toEqual(['template:weekly-review']);
    expect(searchSlash('promote', ctx)).toHaveLength(0);
    expect(searchSlash('promote', { ...ctx, inTodo: true }).map((i) => i.key)).toEqual(['promoteTodo']);
  });

  it('returns an empty list for no match', () => {
    expect(searchSlash('zzzznope', ctx)).toHaveLength(0);
  });
});

describe('templateSlashItems', () => {
  it('offers one item per template, named after it', () => {
    expect(templateSlashItems(DAILY_TEMPLATES.templates).map((i) => i.label)).toEqual(['Workday', 'Weekly review']);
  });
});
