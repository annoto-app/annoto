import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { findEnclosingTaskItemId, isSlashGroup, searchSlash, slashMenu, type SlashEntry, type SlashItem } from '../../lib/editor/slashItems';
import { isPhone } from '../../hooks/usePhone';
import { DocSlashMenu } from './DocSlashMenu';
import { onceLoaded, positionMenu, type FloatingMenu } from './suggestionMenu';

export const slashPluginKey = new PluginKey('docSlashCommand');

/**
 * Slash-command extension for the single-document editor. A `/` at any caret
 * position opens a {@link DocSlashMenu}: the short top-level menu while the
 * query is empty, a flat filtered list once you type. Choosing an item deletes
 * the typed `/query` range and runs it. Keyboard: ↑/↓ move, →/Enter open a
 * group's submenu, ← closes it, Enter runs, Esc closes.
 *
 * `getTemplates` supplies the doc type's templates (the Template submenu).
 */
export const createSlashCommand = (getTemplates: () => SlashItem[] = () => []): Extension =>
  Extension.create({
    name: 'slashCommand',

    addOptions() {
      return {
        suggestion: {
          char: '/',
          pluginKey: slashPluginKey,
          startOfLine: false,
          items: ({ query, editor }: { query: string; editor: Editor }): SlashEntry[] => {
            const ctx = { templates: getTemplates(), inTodo: findEnclosingTaskItemId(editor.state.selection) != null, inTable: editor.isActive('table') };
            if (query.trim()) return searchSlash(query, ctx);
            const menu = slashMenu(ctx);
            return isPhone() ? menu.flatMap((e) => (isSlashGroup(e) ? e.children : e)) : menu; // no room beside it for a second menu
          },
          command: ({ editor, range, props }: { editor: Editor; range: Range; props: SlashItem }) => {
            // Remove the typed "/query" before applying the block command.
            editor.chain().focus().deleteRange(range).run();
            props.run(editor);
          },
          render: () => {
            let renderer: ReactRenderer | null = null;
            let menu: FloatingMenu | null = null;
            let items: SlashEntry[] = [];
            let active = 0;
            let sub: number | null = null;
            let select: (item: SlashItem) => void = () => {};

            const draw = (props: SuggestionProps<SlashEntry, SlashItem>) => {
              items = props.items;
              select = (item: SlashItem) => props.command(item);
              if (active >= items.length) active = Math.max(0, items.length - 1);
              renderer?.updateProps({ query: props.query, items, activeIndex: active, subIndex: sub, onSelect: select, onPoint });
              if (menu && props.clientRect) positionMenu(menu, props.clientRect);
            };
            const redraw = () => renderer?.updateProps({ activeIndex: active, subIndex: sub, onSelect: select, onPoint });
            const current = () => items[active];
            const onPoint = (index: number, child: number | null) => { active = index; sub = child; redraw(); };

            return onceLoaded({
              onStart: (props: SuggestionProps<SlashEntry, SlashItem>) => {
                active = 0;
                sub = null;
                items = props.items;
                select = (item: SlashItem) => props.command(item);
                renderer = new ReactRenderer(DocSlashMenu, {
                  editor: props.editor,
                  props: { query: props.query, items, activeIndex: 0, subIndex: null, onSelect: select, onPoint },
                });
                menu = document.createElement('div');
                menu.className = 'doc-suggestion-floating';
                menu.appendChild(renderer.element);
                document.body.appendChild(menu);
                if (props.clientRect) positionMenu(menu, props.clientRect);
              },
              onUpdate: (props: SuggestionProps<SlashEntry, SlashItem>) => {
                active = 0;
                sub = null;
                draw(props);
              },
              onKeyDown: ({ event }: SuggestionKeyDownProps): boolean => {
                if (items.length === 0) return false; // nothing to choose: ↵ and the arrows are the text's
                const entry = current();
                const children = entry && isSlashGroup(entry) ? entry.children : null;
                const step = (d: number) => {
                  if (sub != null && children) sub = (sub + d + children.length) % children.length;
                  else if (items.length) active = (active + d + items.length) % items.length;
                  redraw();
                  return true;
                };
                if (event.key === 'ArrowDown') return step(1);
                if (event.key === 'ArrowUp') return step(-1);
                if (event.key === 'ArrowRight' && children && sub == null) { sub = 0; redraw(); return true; }
                if (event.key === 'ArrowLeft' && sub != null) { sub = null; redraw(); return true; }
                if (event.key === 'Enter') {
                  if (children) {
                    if (sub == null) { sub = 0; redraw(); } else select(children[sub]);
                  } else if (entry && !isSlashGroup(entry)) select(entry);
                  return true;
                }
                if (event.key === 'Escape') {
                  if (sub != null) { sub = null; redraw(); }
                  return true;
                }
                return false;
              },
              onExit: () => {
                renderer?.destroy();
                menu?.remove();
                renderer = null;
                menu = null;
                active = 0;
                sub = null;
                items = [];
              },
            });
          },
        },
      };
    },

    addProseMirrorPlugins() {
      return [
        Suggestion<SlashEntry, SlashItem>({
          editor: this.editor,
          ...this.options.suggestion,
        }),
      ];
    },
  });
