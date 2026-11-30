import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { parseNaturalDate, type ParsedDate } from '../../lib/tasks/dates';
import { todayIso } from '../../lib/date/day';
import { DocDateMenu } from './DocDateMenu';
import { positionMenu, type FloatingMenu } from './suggestionMenu';

export const dateSuggestionPluginKey = new PluginKey('docDueDate');

/** A single suggestion candidate for a `!date` pick. */
export interface DateItem {
  date: string;  // ISO yyyy-mm-dd
  label: string; // Human-readable label shown in the menu
}

// ── Static quick-picks ────────────────────────────────────────────────────────

const STATIC_LABELS = [
  'Today',
  'Tomorrow',
  'Next week',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/**
 * Build suggestion candidates for a given query, relative to `todayIso`.
 *
 * Order:
 *   1. parseNaturalDate(query) result — if non-null, placed first.
 *   2. Static quick picks (Today / Tomorrow / Next week / 7 weekday names)
 *      each run through parseNaturalDate, filtered by case-insensitive label
 *      prefix match against query, deduplicated by date, capped at 8.
 *
 * Returns [] when nothing matches (TipTap will hide the popup).
 *
 * Exported as a pure function for unit testing.
 */
export function dateSuggestionItems(query: string, today: string): DateItem[] {
  const candidates: DateItem[] = [];
  const seenDates = new Set<string>();

  // 1. Parse the raw query first (exact parse takes precedence)
  const parsed = query.trim() ? parseNaturalDate(query, today) : null;
  if (parsed) {
    candidates.push({ date: parsed.date, label: parsed.label });
    seenDates.add(parsed.date);
  }

  // 2. Static quick picks — filtered by label prefix, deduped by date
  const lowerQuery = query.toLowerCase();
  for (const staticLabel of STATIC_LABELS) {
    if (!staticLabel.toLowerCase().startsWith(lowerQuery)) continue;
    const result: ParsedDate | null = parseNaturalDate(staticLabel, today);
    if (!result) continue;
    if (seenDates.has(result.date)) continue;
    candidates.push({ date: result.date, label: result.label });
    seenDates.add(result.date);
  }

  return candidates.slice(0, 8);
}

// ── Insertion helper ──────────────────────────────────────────────────────────

/**
 * Replace the suggestion `range` (the typed `@query`) with a `dueDate` inline
 * node followed by a space. Exported for direct unit testing of the insertion.
 * Mirrors {@link insertWikiLink} from WikiLinkSuggestion.ts.
 */
export function insertDueDate(
  editor: Editor,
  range: { from: number; to: number },
  date: string,
  label: string,
): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent({ type: 'dueDate', attrs: { date, label } })
    .insertContent(' ')
    .run();
}

// ── Extension ─────────────────────────────────────────────────────────────────

/**
 * `!` date autocomplete extension for the single-document editor. Typing `!`
 * opens a floating menu of date suggestions (natural-language preview + static
 * quick picks). Picking a result inserts a {@link insertDueDate} pill.
 *
 * No store callbacks needed — all resolution is pure / local.
 *
 * NOTE: dates moved off `@` — that char now opens the object-link menu
 * (WikiLinkSuggestion), which is what `@` means in every other notes app.
 * The popup dismisses when `items` returns [] (no match), so a stray `!` in
 * prose costs nothing.
 */
export const createDateSuggestion = (): Extension =>
  Extension.create<{ suggestion: Record<string, unknown> }>({
    name: 'dateSuggestion',

    addOptions() {
      return {
        suggestion: {
          char: '!',
          pluginKey: dateSuggestionPluginKey,
          startOfLine: false,
          allowSpaces: true,

          items: ({ query }: { query: string }): DateItem[] =>
            dateSuggestionItems(query, todayIso()),

          command: ({
            editor,
            range,
            props,
          }: {
            editor: Editor;
            range: Range;
            props: DateItem;
          }) => {
            insertDueDate(editor, range, props.date, props.label);
          },

          render: () => {
            let renderer: ReactRenderer | null = null;
            let menu: FloatingMenu | null = null;
            let results: DateItem[] = [];
            let active = 0;
            let command: (item: DateItem) => void = () => {};

            const onPick = (item: DateItem) => command(item);

            const draw = (props: SuggestionProps<DateItem>) => {
              results = props.items;
              command = props.command;
              if (active >= results.length) active = 0;
              renderer?.updateProps({ results, activeIndex: active, onPick });
              if (menu && props.clientRect) positionMenu(menu, props.clientRect);
            };

            return {
              onStart: (props: SuggestionProps<DateItem>) => {
                active = 0;
                results = props.items;
                command = props.command;
                renderer = new ReactRenderer(DocDateMenu, {
                  editor: props.editor,
                  props: { results, activeIndex: 0, onPick },
                });
                menu = document.createElement('div');
                menu.className = 'doc-suggestion-floating';
                menu.style.position = 'absolute';
                menu.style.zIndex = '60';
                menu.appendChild(renderer.element);
                document.body.appendChild(menu);
                if (props.clientRect) positionMenu(menu, props.clientRect);
              },

              onUpdate: (props: SuggestionProps<DateItem>) => {
                active = 0;
                draw(props);
              },

              onKeyDown: ({ event }: SuggestionKeyDownProps): boolean => {
                if (event.key === 'ArrowDown') {
                  active = results.length ? (active + 1) % results.length : 0;
                  renderer?.updateProps({ activeIndex: active });
                  return true;
                }
                if (event.key === 'ArrowUp') {
                  active = results.length
                    ? (active - 1 + results.length) % results.length
                    : 0;
                  renderer?.updateProps({ activeIndex: active });
                  return true;
                }
                if (event.key === 'Enter') {
                  if (results.length > 0) onPick(results[active]);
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
              },
            };
          },
        },
      };
    },

    addProseMirrorPlugins() {
      return [
        Suggestion<DateItem>({
          editor: this.editor,
          ...(this.options.suggestion as object),
        }),
      ];
    },
  });
