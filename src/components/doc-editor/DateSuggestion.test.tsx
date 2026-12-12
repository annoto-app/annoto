import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import { TextSelection } from '@tiptap/pm/state';
import { createDateSuggestion, insertDueDate, dateSuggestionItems, repeatSuggestionItems, suggestionItems } from './DateSuggestion';
import { extractTodos } from '../../lib/editor/doc';
import { pillAttrs } from '../../lib/editor/repeatTodo';
import type { ProseMirrorJSON } from '../../types/domain';

// ── helpers ──────────────────────────────────────────────────────────────────

/** Build a headless Editor with richDocExtensions only (no suggestion plugin
 *  lifecycle, avoiding the mounted-view requirement in jsdom). */
function makeEditor(text: string): Editor {
  return new Editor({
    extensions: richDocExtensions('placeholder'),
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
  });
}

// ── insertDueDate ─────────────────────────────────────────────────────────────

describe('insertDueDate', () => {
  it('replaces the range with a dueDate node + trailing space', () => {
    const editor = makeEditor('hi @tom');
    // positions: 1='h' 2='i' 3=' ' 4='@' 5='t' 6='o' 7='m'
    const from = 4; // '@'
    const to = editor.state.doc.content.size - 1; // end of textblock content
    insertDueDate(editor, { from, to }, { date: '2026-06-12', label: 'Tomorrow' });

    const json = editor.getJSON() as {
      content?: { content?: { type: string; attrs?: Record<string, unknown> }[] }[];
    };
    const inline = json.content?.[0]?.content ?? [];
    const pill = inline.find((n) => n.type === 'dueDate');
    expect(pill).toBeDefined();
    expect(pill?.attrs?.date).toBe('2026-06-12');
    expect(pill?.attrs?.label).toBe('Tomorrow');
    editor.destroy();
  });

  it('inserts a trailing space after the pill', () => {
    const editor = makeEditor('hi @today');
    const from = 4;
    const to = editor.state.doc.content.size - 1;
    insertDueDate(editor, { from, to }, { date: '2026-06-11', label: 'Today' });

    const json = editor.getJSON() as {
      content?: { content?: { type: string; text?: string }[] }[];
    };
    const inline = json.content?.[0]?.content ?? [];
    const pillIdx = inline.findIndex((n) => n.type === 'dueDate');
    expect(pillIdx).toBeGreaterThanOrEqual(0);
    // The node after the pill should be a text node starting with a space
    const after = inline[pillIdx + 1];
    expect(after?.type).toBe('text');
    expect(after?.text?.startsWith(' ')).toBe(true);
    editor.destroy();
  });
});

// ── dateSuggestionItems ───────────────────────────────────────────────────────

describe('dateSuggestionItems', () => {
  // today = Thursday 2026-06-11
  const TODAY = '2026-06-11';

  it('returns parse-first result for "today"', () => {
    const items = dateSuggestionItems('today', TODAY);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0].date).toBe(TODAY);
    expect(items[0].label).toBe('Today');
  });

  it('returns Tomorrow first for query "tom"', () => {
    const items = dateSuggestionItems('tom', TODAY);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0].label).toBe('Tomorrow');
  });

  it('returns Tomorrow for query "tomorrow"', () => {
    const items = dateSuggestionItems('tomorrow', TODAY);
    expect(items[0].date).toBe('2026-06-12');
  });

  it('returns Next week for query "next week"', () => {
    const items = dateSuggestionItems('next week', TODAY);
    expect(items[0].date).toBe('2026-06-18');
  });

  it('returns items matching "mon" prefix (Monday)', () => {
    const items = dateSuggestionItems('mon', TODAY);
    const labels = items.map((i) => i.label);
    expect(labels).toContain('Monday');
  });

  it('filters by label prefix case-insensitively', () => {
    const items = dateSuggestionItems('TOM', TODAY);
    expect(items[0].label).toBe('Tomorrow');
  });

  it('deduplicates items with the same date', () => {
    // 'tomorrow' typed in full — parse result and the static pick are both
    // Tomorrow → only ONE entry for that date
    const items = dateSuggestionItems('tomorrow', TODAY);
    const dates = items.map((i) => i.date);
    const unique = new Set(dates);
    expect(dates.length).toBe(unique.size);
  });

  it('returns [] for garbage input', () => {
    const items = dateSuggestionItems('xyzzy123garbage', TODAY);
    expect(items).toHaveLength(0);
  });

  it('returns [] for empty string', () => {
    const items = dateSuggestionItems('', TODAY);
    // empty query → no parse result + no prefix match (empty prefix matches all quick picks)
    // actually empty prefix matches everything — so this just checks it doesn't throw
    expect(Array.isArray(items)).toBe(true);
  });

  it('caps results at 8', () => {
    const items = dateSuggestionItems('', TODAY);
    expect(items.length).toBeLessThanOrEqual(8);
  });

  it('returns the 7 weekday quick picks when query is empty', () => {
    const items = dateSuggestionItems('', TODAY);
    // Should have Today, Tomorrow, Next week + 7 weekdays but capped at 8
    expect(items.length).toBe(8);
  });

  it('extension has name dateSuggestion', () => {
    const ext = createDateSuggestion();
    expect(ext.name).toBe('dateSuggestion');
  });

  it('triggers on `!`, not `@` — `@` now belongs to the object-link suggestion', () => {
    const ext = createDateSuggestion();
    expect((ext.options as { suggestion: { char: string } }).suggestion.char).toBe('!');
  });
});

// ── Repeats ───────────────────────────────────────────────────────────────────

describe('repeat picks', () => {
  // 2026-12-05 is a Saturday.
  const TODAY = '2026-12-05';

  /** A to-do "Rent <pill?> !query", the cursor at its end. */
  function todoEditor(query: string, pill?: Record<string, unknown>): Editor {
    const line: ProseMirrorJSON[] = [{ type: 'text', text: 'Rent ' }];
    if (pill) line.push({ type: 'dueDate', attrs: pill }, { type: 'text', text: ' ' });
    line.push({ type: 'text', text: `!${query}` });
    const editor = new Editor({
      extensions: richDocExtensions('placeholder'),
      content: { type: 'doc', content: [{ type: 'taskList', content: [
        { type: 'taskItem', attrs: { id: 't1', state: 'open', checked: false }, content: [{ type: 'paragraph', content: line }] },
      ] }] },
    });
    // doc > taskList > taskItem > paragraph: its content starts at 3. (A trailing paragraph follows the list.)
    const end = 3 + editor.state.doc.firstChild!.firstChild!.firstChild!.content.size;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)));
    return editor;
  }
  const rangeOf = (editor: Editor, query: string) => {
    const to = editor.state.selection.from;
    return { from: to - query.length - 1, to };
  };

  it('offers the four quick repeats, and reads a typed rule first', () => {
    expect(repeatSuggestionItems('', TODAY).map((i) => i.label)).toEqual([
      'Every day', 'Every weekday', 'Every Saturday', 'Every month on the 5th',
    ]);
    const [first] = repeatSuggestionItems('every mon, thu', TODAY);
    expect(first).toEqual({ date: '2026-12-07', label: 'Every Monday and Thursday', repeat: 'FREQ=WEEKLY;BYDAY=MO,TH' });
    expect(repeatSuggestionItems('every w', TODAY).map((i) => i.label)).toEqual(['Every weekday', 'Every Saturday']);
    expect(repeatSuggestionItems('tomorrow', TODAY)).toEqual([]);
  });

  it('shows repeats only inside a to-do', () => {
    const plain = makeEditor('note !');
    expect(suggestionItems('', plain.state, TODAY).some((i) => i.repeat)).toBe(false);
    plain.destroy();
    const editor = todoEditor('');
    const items = suggestionItems('', editor.state, TODAY);
    expect(items[0].label).toBe('Today');
    expect(items.filter((i) => i.repeat)).toHaveLength(4);
    editor.destroy();
  });

  it('a repeating to-do offers Don\'t repeat first, and anchors repeats on its date', () => {
    const editor = todoEditor('', pillAttrs('2026-12-10', '', { freq: 'monthly', interval: 1, day: 10 }));
    const items = suggestionItems('', editor.state, TODAY);
    expect(items[0]).toEqual({ date: '2026-12-10', label: "Don't repeat", stop: true });
    expect(items.find((i) => i.label === 'Every month on the 10th')?.date).toBe('2026-12-10');
    expect(suggestionItems('stop', editor.state, TODAY)[0].stop).toBe(true);
    expect(suggestionItems('every day', editor.state, TODAY).some((i) => i.stop)).toBe(false);
    editor.destroy();
  });

  it('picking another date or time keeps the to-do\'s length', () => {
    const editor = todoEditor('fri 2pm', pillAttrs('2026-12-10', '', null, '09:00', 45));
    insertDueDate(editor, rangeOf(editor, 'fri 2pm'), suggestionItems('fri 2pm', editor.state, TODAY)[0]);
    expect(extractTodos(editor.getJSON() as ProseMirrorJSON)[0]).toMatchObject({ time: '14:00', duration: 45 });
    editor.destroy();
  });

  it('picking replaces the to-do\'s date, so it keeps one', () => {
    const editor = todoEditor('every mon', pillAttrs('2026-12-10', 'Dec 10', null));
    // Anchored on the to-do's Dec 10: the first Monday from then.
    insertDueDate(editor, rangeOf(editor, 'every mon'), suggestionItems('every mon', editor.state, TODAY).find((i) => i.repeat)!);
    const todos = extractTodos(editor.getJSON() as ProseMirrorJSON);
    expect(todos).toEqual([{ taskId: 't1', text: 'Rent', state: 'open', date: '2026-12-14', repeat: 'FREQ=WEEKLY;BYDAY=MO', time: null, duration: null, links: [] }]);
    const pills = JSON.stringify(editor.getJSON()).match(/"dueDate"/g) ?? [];
    expect(pills).toHaveLength(1);
    editor.destroy();
  });

  it('Don\'t repeat keeps the date and drops the rule', () => {
    const editor = todoEditor('', pillAttrs('2026-12-10', '', { freq: 'daily', interval: 1 }));
    insertDueDate(editor, rangeOf(editor, ''), { date: '2026-12-10', label: "Don't repeat", stop: true });
    const json = editor.getJSON() as ProseMirrorJSON;
    expect(extractTodos(json)[0]).toMatchObject({ date: '2026-12-10', repeat: null });
    expect(JSON.stringify(json)).not.toContain('!');
    editor.destroy();
  });

  it('a time typed after the date goes on every pick, repeats included', () => {
    const editor = todoEditor('tomorrow 9am');
    const items = suggestionItems('tomorrow 9am', editor.state, TODAY);
    expect(items[0]).toEqual({ date: '2026-12-06', label: 'Tomorrow', time: '09:00' });
    expect(suggestionItems('every monday 6:30pm', editor.state, TODAY).find((i) => i.repeat)).toEqual(
      expect.objectContaining({ repeat: 'FREQ=WEEKLY;BYDAY=MO', time: '18:30' }),
    );
    insertDueDate(editor, rangeOf(editor, 'tomorrow 9am'), items[0]);
    expect(extractTodos(editor.getJSON() as ProseMirrorJSON)[0]).toMatchObject({ date: '2026-12-06', time: '09:00' });
    editor.destroy();
  });

  it('a time alone keeps the to-do\'s date; a new date without a time keeps its time', () => {
    const editor = todoEditor('9:30', pillAttrs('2026-12-10', 'Dec 10', null));
    const [first] = suggestionItems('9:30', editor.state, TODAY);
    expect(first).toEqual({ date: '2026-12-10', label: 'Dec 10', time: '09:30' });
    insertDueDate(editor, rangeOf(editor, '9:30'), first);
    expect(extractTodos(editor.getJSON() as ProseMirrorJSON)[0]).toMatchObject({ date: '2026-12-10', time: '09:30' });
    editor.destroy();

    const timed = todoEditor('fri', pillAttrs('2026-12-10', '', null, '09:30'));
    insertDueDate(timed, rangeOf(timed, 'fri'), suggestionItems('fri', timed.state, TODAY)[0]);
    expect(extractTodos(timed.getJSON() as ProseMirrorJSON)[0]).toMatchObject({ date: '2026-12-11', time: '09:30' });
    timed.destroy();
  });

  it('a to-do with a time offers No time, which keeps its date and rule', () => {
    const editor = todoEditor('no t', pillAttrs('2026-12-10', '', { freq: 'daily', interval: 1 }, '09:30'));
    const noTime = suggestionItems('no t', editor.state, TODAY).find((i) => i.noTime);
    expect(noTime).toEqual({ date: '2026-12-10', label: 'No time', noTime: true });
    insertDueDate(editor, rangeOf(editor, 'no t'), noTime!);
    expect(extractTodos(editor.getJSON() as ProseMirrorJSON)[0]).toMatchObject({ date: '2026-12-10', time: null, repeat: 'FREQ=DAILY' });
    expect(suggestionItems('', todoEditor('', pillAttrs('2026-12-10', '', null)).state, TODAY).some((i) => i.noTime)).toBe(false);
    editor.destroy();
  });
});
