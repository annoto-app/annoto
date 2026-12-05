import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey, type EditorState } from '@tiptap/pm/state';
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import type { TagRow } from '../../lib/tags/suggest';
import { TagSuggestMenu } from '../tag/TagSuggestMenu';
import { positionMenu, type FloatingMenu } from './suggestionMenu';

export const tagSuggestionPluginKey = new PluginKey('docTag');

export interface TagSuggestionOptions {
  /** The menu's rows for the text typed after `#`; null where the editor has no object to tag (a template). */
  getRows: (query: string) => TagRow[] | null;
  /** Tag the object being edited (an existing tag's name, or a new one). */
  onTag: (name: string) => void;
}

/**
 * Whether `#` at `range` should open the menu. Not in code (`#include`, `#fff`), not for a number (`#2`, an
 * issue), and at the start of a line only once something follows: `# ` there is the heading shortcut.
 */
export function allowTagMenu(state: EditorState, range: Range): boolean {
  const $from = state.doc.resolve(range.from);
  if ($from.parent.type.spec.code) return false;
  if ($from.marks().some((m) => m.type.spec.code)) return false;
  const query = state.doc.textBetween(range.from, range.to).slice(1);
  if (/^\d+$/.test(query)) return false;
  return query.length > 0 || range.from > $from.start();
}

/**
 * `#` tag autocomplete (#12). Tags belong to the object, not to a place in its text: picking a row removes the
 * typed `#text` and tags the object, the same as its tag field, where the tag then shows.
 */
export const createTagSuggestion = (options: TagSuggestionOptions): Extension =>
  Extension.create<{ suggestion: Record<string, unknown> }>({
    name: 'tagSuggestion',

    addOptions() {
      return {
        suggestion: {
          char: '#',
          pluginKey: tagSuggestionPluginKey,
          startOfLine: false,
          allowSpaces: false,
          allow: ({ state, range }: { state: EditorState; range: Range }) =>
            options.getRows('') !== null && allowTagMenu(state, range),
          items: ({ query }: { query: string }): TagRow[] => options.getRows(query) ?? [],
          command: ({ editor, range, props }: { editor: Editor; range: Range; props: TagRow }) => {
            editor.chain().focus().deleteRange(range).run();
            options.onTag(props.kind === 'tag' ? props.tag.name : props.name);
          },
          render: () => {
            let renderer: ReactRenderer | null = null;
            let menu: FloatingMenu | null = null;
            let rows: TagRow[] = [];
            let active = 0;
            let command: (row: TagRow) => void = () => {};
            const onPick = (row: TagRow) => command(row);

            const draw = (props: SuggestionProps<TagRow, TagRow>) => {
              rows = props.items;
              command = props.command;
              renderer?.updateProps({ rows, activeIndex: active, onPick });
              if (menu && props.clientRect) positionMenu(menu, props.clientRect);
            };

            return {
              onStart: (props: SuggestionProps<TagRow, TagRow>) => {
                active = props.query ? 0 : -1;
                rows = props.items;
                command = props.command;
                renderer = new ReactRenderer(TagSuggestMenu, { editor: props.editor, props: { rows, activeIndex: active, onPick } });
                menu = document.createElement('div');
                menu.className = 'doc-suggestion-floating';
                menu.style.position = 'absolute';
                menu.style.zIndex = '60';
                menu.appendChild(renderer.element);
                document.body.appendChild(menu);
                if (props.clientRect) positionMenu(menu, props.clientRect);
              },
              onUpdate: (props: SuggestionProps<TagRow, TagRow>) => {
                // Nothing is chosen until a letter follows `#`, so `#` then Enter is still a new line.
                active = props.query ? 0 : -1;
                draw(props);
              },
              onKeyDown: ({ event }: SuggestionKeyDownProps): boolean => {
                // No rows, no menu: keys go to the text (Enter still starts a new line).
                if (rows.length === 0) return false;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  const down = event.key === 'ArrowDown';
                  active = active < 0 ? (down ? 0 : rows.length - 1) : (active + (down ? 1 : rows.length - 1)) % rows.length;
                  renderer?.updateProps({ activeIndex: active });
                  return true;
                }
                if ((event.key === 'Enter' || event.key === 'Tab') && active >= 0) {
                  onPick(rows[active]);
                  return true;
                }
                return false;
              },
              onExit: () => {
                renderer?.destroy();
                menu?.remove();
                renderer = null;
                menu = null;
                rows = [];
                active = 0;
              },
            };
          },
        },
      };
    },

    addProseMirrorPlugins() {
      return [Suggestion<TagRow, TagRow>({ editor: this.editor, ...(this.options.suggestion as object) })];
    },
  });
