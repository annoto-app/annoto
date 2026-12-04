import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { DocWikiMenu } from './DocWikiMenu';
import { positionMenu, type FloatingMenu } from './suggestionMenu';
import { splitAlias } from '../../lib/editor/wikilink';

export const wikiPluginKey = new PluginKey('docWikiLink');

/** How many "create as <type>" rows the menu will ever show. */
const MAX_CREATE_TYPES = 6;

/**
 * The types offered as "create" rows, Page first (so Enter still makes a plain
 * page), Daily Note dropped (those are keyed by date, never created by title),
 * and capped so a workspace with many custom types can't grow the menu forever.
 */
export function createTypeOptions(
  types: ObjectType[],
  pageTypeId: string,
  dailyNoteTypeId: string | null,
): ObjectType[] {
  return types
    .filter((t) => t.id !== dailyNoteTypeId)
    .slice()
    .sort((a, b) => Number(b.id === pageTypeId) - Number(a.id === pageTypeId))
    .slice(0, MAX_CREATE_TYPES);
}

export interface WikiLinkSuggestionOptions {
  /** Resolve objects matching the typed query. */
  onSearchObjects: (query: string) => Promise<AnnotoObject[]>;
  /** Create a new object of `typeId` from a title; resolve to its id (or '' to cancel). */
  onCreateObject: (title: string, typeId: string) => Promise<string>;
  /** Types offered as create rows — read at menu-open time so new types show up. */
  getCreateTypes: () => ObjectType[];
  /** All types, for tinting result rows. Optional — rows fall back to neutral. */
  getTypes?: () => ObjectType[];
  /** Trigger character(s). Defaults to `[[`; DocEditor also mounts an `@` instance. */
  char?: string;
  /** Extension name — must be unique per mounted instance. */
  name?: string;
}

/** Selection shapes the suggestion `command` accepts. `alias`: the text typed after `|` (`[[Title|alias`). */
type WikiSelection =
  | { kind: 'pick'; object: AnnotoObject; alias?: string | null }
  | { kind: 'create'; title: string; typeId: string; alias?: string | null };

/**
 * Replace the suggestion `range` (the typed `[[query`) with a `wikilink` inline
 * node followed by a space. Exported for direct unit testing of the insertion.
 */
export function insertWikiLink(
  editor: Editor,
  range: { from: number; to: number },
  targetId: string,
  label: string,
  alias: string | null = null,
): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent({ type: 'wikilink', attrs: { targetId, label, alias } })
    .insertContent(' ')
    .run();
}

/**
 * Wikilink autocomplete extension for the single-document editor. Replaces the
 * legacy `onUpdate` regex state machine with a TipTap Suggestion. Picking a
 * result inserts a {@link insertWikiLink} node; a "create" row calls the injected
 * `onCreateObject` with the chosen type, then inserts. Store-backed callbacks are
 * injected by `DocEditor`.
 *
 * Mounted twice: on `[[` and on `@`. Both do the same thing — link an existing
 * object or create one — so `char`/`name` are the only difference. Each instance
 * needs its own PluginKey: two Suggestion plugins sharing one key cannot coexist.
 *
 * NOTE: `@` also appears in prose (emails). TipTap's default `allowedPrefixes`
 * only fires after whitespace/line start, so `alex@example.com` stays inert.
 */
export const createWikiLinkSuggestion = (options: WikiLinkSuggestionOptions): Extension => {
  const name = options.name ?? 'wikilinkSuggestion';
  const char = options.char ?? '[[';
  const pluginKey = name === 'wikilinkSuggestion' ? wikiPluginKey : new PluginKey(name);
  return Extension.create<{ suggestion: Record<string, unknown> }>({
    name,

    addOptions() {
      return {
        suggestion: {
          char,
          pluginKey,
          startOfLine: false,
          allowSpaces: true,
          // `[[Title|alias`: search the title; the alias is what the link will show.
          items: ({ query }: { query: string }): Promise<AnnotoObject[]> => options.onSearchObjects(splitAlias(query).search),
          command: ({ editor, range, props }: { editor: Editor; range: Range; props: WikiSelection }) => {
            const alias = props.alias ?? null;
            if (props.kind === 'pick') {
              insertWikiLink(editor, range, props.object.id, props.object.title || 'Untitled', alias);
            } else {
              void options.onCreateObject(props.title, props.typeId).then((id) => {
                if (id) insertWikiLink(editor, range, id, props.title, alias);
              });
            }
          },
          render: () => {
            let renderer: ReactRenderer | null = null;
            let menu: FloatingMenu | null = null;
            let results: AnnotoObject[] = [];
            let types: ObjectType[] = [];
            let active = 0;
            let query = '';
            let alias: string | null = null;
            let command: (sel: WikiSelection) => void = () => {};

            const onPick = (o: AnnotoObject) => command({ kind: 'pick', object: o, alias });
            const onCreate = (title: string, typeId: string) => command({ kind: 'create', title, typeId, alias });
            const readQuery = (raw: string) => {
              const parts = splitAlias(raw);
              query = parts.search;
              alias = parts.alias;
            };
            // Arrows walk whichever list the menu is showing: hits, else create rows.
            const rowCount = () => (results.length > 0 ? results.length : types.length);

            const draw = (props: SuggestionProps<AnnotoObject, WikiSelection>) => {
              results = props.items;
              types = options.getCreateTypes();
              readQuery(props.query);
              command = props.command;
              if (active >= rowCount()) active = 0;
              renderer?.updateProps({ query, alias, results, types, allTypes: options.getTypes?.() ?? [], activeIndex: active, onPick, onCreate });
              if (menu && props.clientRect) positionMenu(menu, props.clientRect);
            };

            return {
              onStart: (props: SuggestionProps<AnnotoObject, WikiSelection>) => {
                active = 0;
                results = props.items;
                types = options.getCreateTypes();
                readQuery(props.query);
                command = props.command;
                renderer = new ReactRenderer(DocWikiMenu, {
                  editor: props.editor,
                  props: { query, alias, results, types, allTypes: options.getTypes?.() ?? [], activeIndex: 0, onPick, onCreate },
                });
                menu = document.createElement('div');
                menu.className = 'doc-suggestion-floating';
                menu.style.position = 'absolute';
                menu.style.zIndex = '60';
                menu.appendChild(renderer.element);
                document.body.appendChild(menu);
                if (props.clientRect) positionMenu(menu, props.clientRect);
              },
              onUpdate: (props: SuggestionProps<AnnotoObject, WikiSelection>) => {
                active = 0;
                draw(props);
              },
              onKeyDown: ({ event }: SuggestionKeyDownProps): boolean => {
                const rows = rowCount();
                if (event.key === 'ArrowDown') {
                  active = rows ? (active + 1) % rows : 0;
                  renderer?.updateProps({ activeIndex: active });
                  return true;
                }
                if (event.key === 'ArrowUp') {
                  active = rows ? (active - 1 + rows) % rows : 0;
                  renderer?.updateProps({ activeIndex: active });
                  return true;
                }
                if (event.key === 'Enter') {
                  const trimmed = query.trim();
                  if (results.length > 0) onPick(results[active]);
                  else if (trimmed.length > 0 && types[active]) onCreate(trimmed, types[active].id);
                  return true;
                }
                if (event.key === 'Escape') return true;
                return false;
              },
              onExit: () => {
                renderer?.destroy();
                menu?.remove();
                renderer = null;
                menu = null;
                active = 0;
                results = [];
                types = [];
                query = '';
                alias = null;
              },
            };
          },
        },
      };
    },

    addProseMirrorPlugins() {
      return [
        Suggestion<AnnotoObject, WikiSelection>({
          editor: this.editor,
          ...(this.options.suggestion as object),
        }),
      ];
    },
  });
};
