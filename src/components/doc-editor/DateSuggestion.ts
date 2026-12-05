import { Extension, type Editor, type Range } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { parseNaturalDate, type ParsedDate } from '../../lib/tasks/dates';
import { describeRule, firstOccurrence, formatRule, parseRepeatText, parseRule } from '../../lib/tasks/repeat';
import { pillAttrs, pillRule, pillTime, withTimeAttrs, withoutRuleAttrs } from '../../lib/editor/repeatTodo';
import { splitTime } from '../../lib/tasks/time';
import { formatDueLabel } from '../../lib/tasks/format';
import { pillPos } from '../../lib/editor/TodoRepeat';
import { todayIso } from '../../lib/date/day';
import { DocDateMenu } from './DocDateMenu';
import { positionMenu, type FloatingMenu } from './suggestionMenu';

export const dateSuggestionPluginKey = new PluginKey('docDueDate');

/** A single suggestion candidate for a `!date` pick. */
export interface DateItem {
  date: string;  // ISO yyyy-mm-dd
  label: string; // Human-readable label shown in the menu
  /** A repeat pick: the rule's stored text. */
  repeat?: string;
  /** "Don't repeat": the to-do keeps its date, without the rule. */
  stop?: boolean;
  /** The time typed with it ('HH:MM'). A pick without one keeps the pill's time. */
  time?: string;
  /** "No time": the pill keeps its date and rule, without the time. */
  noTime?: boolean;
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

const REPEAT_PICKS = ['Every day', 'Every weekday', 'Every week', 'Every month'];
const STOP_WORDS = ["don't repeat", 'stop repeating', 'never', 'no repeat'];
const NO_TIME_WORDS = ['no time', 'remove time', 'all day'];
const MAX_DATES = 8;
const MAX_REPEATS = 5;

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

  return candidates.slice(0, MAX_DATES);
}

/**
 * Repeat candidates: the query read as a rule ('every 2 weeks on mon'), then the quick picks it prefixes. A week or
 * month without a day takes `anchor`'s, and the first date is the first fitting day on or after it.
 */
export function repeatSuggestionItems(query: string, anchor: string): DateItem[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: DateItem[] = [];
  for (const text of [query, ...REPEAT_PICKS.filter((p) => p.toLowerCase().startsWith(q))]) {
    const rule = parseRepeatText(text, anchor);
    const repeat = rule ? formatRule(rule) : null;
    if (!rule || !repeat || seen.has(repeat)) continue;
    seen.add(repeat);
    out.push({ date: firstOccurrence(rule, anchor), label: describeRule(rule), repeat });
  }
  return out.slice(0, MAX_REPEATS);
}

/** The innermost to-do around `pos`, with its position; null outside a to-do. */
function todoAt(doc: PMNode, pos: number): { item: PMNode; pos: number } | null {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type.name === 'taskItem') return { item: $pos.node(d), pos: $pos.before(d) };
  }
  return null;
}

/**
 * Everything the menu offers at `pos` (the cursor by default). A time at the end of the query ('tomorrow 9am') goes
 * on every pick; a time alone keeps a to-do's date. Inside a to-do it adds repeat picks, anchored on the to-do's date
 * when that is still ahead; a to-do that repeats already gets "Don't repeat" too, and its repeat picks come first.
 * A to-do with a time gets "No time".
 */
export function suggestionItems(query: string, state: EditorState, today: string, pos = state.selection.from): DateItem[] {
  const { rest, time } = splitTime(query);
  const timed = (items: DateItem[]): DateItem[] => (time ? items.map((item) => ({ ...item, time })) : items);
  const todo = todoAt(state.doc, pos);
  const at = todo ? pillPos(todo.item, todo.pos) : null;
  const pill = at === null ? null : state.doc.nodeAt(at);
  const due = typeof pill?.attrs.date === 'string' ? pill.attrs.date : null;
  // '!9am' in a to-do with a date: the same day, at that time.
  const sameDay: DateItem[] = time && !rest.trim() && due ? [{ date: due, label: formatDueLabel(due, today), time }] : [];
  const dates = [...sameDay, ...timed(dateSuggestionItems(rest, today)).filter((d) => !sameDay.some((s) => s.date === d.date))];
  if (!todo) return dates;
  const rule = pill ? pillRule(pill.attrs) : null;
  const q = query.trim().toLowerCase();
  const stop: DateItem[] = rule && due && STOP_WORDS.some((w) => w.startsWith(q)) ? [{ date: due, label: "Don't repeat", stop: true }] : [];
  const noTime: DateItem[] = pill && due && pillTime(pill.attrs) && NO_TIME_WORDS.some((w) => w.startsWith(q))
    ? [{ date: due, label: 'No time', noTime: true }]
    : [];
  const repeats = [...stop, ...timed(repeatSuggestionItems(rest, due && due > today ? due : today))];
  return rule ? [...repeats, ...dates, ...noTime] : [...dates, ...noTime, ...repeats];
}

/** The attributes a pick gives the pill that had `old`: a new date and rule keep its time unless the pick has one. */
export function pickedPillAttrs(item: DateItem, old: Record<string, unknown> | undefined): Record<string, unknown> {
  if (item.stop) return withoutRuleAttrs(old);
  if (item.noTime) return withTimeAttrs(old, null);
  return pillAttrs(item.date, item.label, parseRule(item.repeat), item.time ?? pillTime(old));
}

// ── Insertion helper ──────────────────────────────────────────────────────────

/**
 * Replace the suggestion `range` (the typed `!query`) with a `dueDate` inline
 * node followed by a space. Inside a to-do the pick replaces the to-do's own
 * date pill, so a to-do keeps one date (and its time, unless the pick has one); "Don't repeat" and "No time" only
 * take the rule or the time off it.
 * Exported for direct unit testing of the insertion.
 */
export function insertDueDate(editor: Editor, range: { from: number; to: number }, item: DateItem): void {
  editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const todo = todoAt(tr.doc, range.from);
      const old = todo ? pillPos(todo.item, todo.pos) : null;
      if (item.stop || item.noTime) {
        tr.delete(range.from, range.to);
        if (old !== null) {
          const at = tr.mapping.map(old);
          tr.setNodeMarkup(at, undefined, pickedPillAttrs(item, tr.doc.nodeAt(at)?.attrs));
        }
        return true;
      }
      const pill = state.schema.nodes.dueDate.create(pickedPillAttrs(item, old === null ? undefined : tr.doc.nodeAt(old)?.attrs));
      tr.replaceWith(range.from, range.to, [pill, state.schema.text(' ')]);
      if (old !== null) {
        const at = tr.mapping.map(old);
        // Its trailing space goes with it (the menu wrote one after it).
        const end = tr.doc.textBetween(at + 1, Math.min(at + 2, tr.doc.content.size)) === ' ' ? at + 2 : at + 1;
        tr.delete(at, end);
      }
      return true;
    })
    .run();
}

/** The caret right after the date pill at `pos`, so the next key types beside it instead of replacing a selected pill. */
export function caretAfterPill(editor: Editor, pos: number): void {
  editor.chain().focus().command(({ tr }) => {
    tr.setSelection(TextSelection.create(tr.doc, Math.min(pos + 1, tr.doc.content.size)));
    return true;
  }).run();
}

/** Change the date pill at `pos` to the pick (see {@link pickedPillAttrs}). */
export function setPillDate(editor: Editor, pos: number, item: DateItem): void {
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      const pill = tr.doc.nodeAt(pos);
      if (pill?.type.name !== 'dueDate') return false;
      tr.setNodeMarkup(pos, undefined, pickedPillAttrs(item, pill.attrs));
      tr.setSelection(TextSelection.create(tr.doc, pos + 1));
      return true;
    })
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

          items: ({ query, editor }: { query: string; editor: Editor }): DateItem[] =>
            suggestionItems(query, editor.state, todayIso()),

          command: ({
            editor,
            range,
            props,
          }: {
            editor: Editor;
            range: Range;
            props: DateItem;
          }) => {
            insertDueDate(editor, range, props);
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
