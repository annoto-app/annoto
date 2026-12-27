import { ACTIONS, comboParts, keysFor, type ActionId } from './keymap';

/*
 * Every shortcut, grouped as docs/keyboard.md groups them, for the shortcut sheet (⌘/). A changeable
 * one names its action, so the sheet shows the keys the person chose in Settings › Keyboard; a fixed
 * one is written as combos in the keymap's format ("Mod+Alt+ArrowUp"), so ⌘ and ⌥ read Ctrl and Alt
 * off a Mac; `typed` is what is typed in a note. Any of several combos or typed forms works.
 * A new shortcut goes here and in docs/keyboard.md.
 */

type Row =
  | { action: ActionId; about?: string }
  | { what: string; combos: string[]; about?: string }
  | { what: string; typed: string[]; about?: string };

interface Group { title: string; about?: string; desktop?: boolean; rows: Row[] }

const GROUPS: readonly Group[] = [
  {
    title: 'Anywhere in Annoto',
    rows: [
      { action: 'search' },
      { action: 'newObject' },
      { action: 'sidebar' },
      { action: 'newTab' },
      { action: 'closeTab' },
      { action: 'reopenTab' },
      { action: 'copyLink' },
      { action: 'back', about: "Or the mouse's back button" },
      { action: 'forward', about: "Or the mouse's forward button" },
      { what: 'Go to tab 1 to 9', combos: ['Mod+1–9'] },
      { what: 'Open a search result in a new tab', combos: ['Mod+Enter'] },
      { what: "Open a sidebar row's menu", combos: ['Shift+F10'], about: 'The menu key or a right-click too' },
      { action: 'shortcuts' },
    ],
  },
  {
    // The launcher and dictation are the desktop app's: a system-wide hotkey and a local speech model.
    title: 'From any app',
    desktop: true,
    rows: [
      { action: 'launcher', about: 'Works from any app while Annoto runs' },
      { action: 'dictate', about: 'Hold to talk; a tap keeps listening' },
    ],
  },
  {
    title: 'Writing',
    rows: [
      { what: 'Find and replace in the note', combos: ['Mod+KeyF'] },
      { what: 'Fold or unfold the section', combos: ['Mod+Period'], about: 'From its heading or any line under it; in a toggle, opens or closes it' },
      { what: 'Rewrite the selection', combos: ['Mod+KeyJ'], about: 'In the desktop app, with the writing model' },
      { what: 'Insert a block', typed: ['/'] },
      { what: 'Link an object', typed: ['[[', '@'] },
      { what: 'Add a date', typed: ['!'], about: 'In a to-do, also a repeat: !every Monday' },
      { what: 'To-do', typed: ['[ ]'] },
      { what: 'Headings', typed: ['#', '##', '###'] },
      { what: 'List', typed: ['-', '1.'] },
      { what: 'Quote', typed: ['>'] },
      { what: 'Code block', typed: ['```'] },
      { what: 'Divider', typed: ['---'] },
      { what: 'Table', typed: ['| a | b |'], about: 'Then ↵: a table with that header row' },
      { what: 'Move the block up', combos: ['Alt+ArrowUp'] },
      { what: 'Move the block down', combos: ['Alt+ArrowDown'] },
      { what: 'Duplicate the block', combos: ['Mod+KeyD'] },
      { what: 'Select the block', combos: ['Escape'] },
    ],
  },
  {
    title: 'Tables',
    rows: [
      { what: 'Next cell', combos: ['Tab'], about: 'In the last cell, adds a row' },
      { what: 'Previous cell', combos: ['Shift+Tab'] },
      { what: 'Add a row above', combos: ['Mod+Alt+ArrowUp'] },
      { what: 'Add a row below', combos: ['Mod+Alt+ArrowDown'] },
      { what: 'Add a column left', combos: ['Mod+Alt+ArrowLeft'] },
      { what: 'Add a column right', combos: ['Mod+Alt+ArrowRight'] },
      { what: 'Select cells', combos: ['Shift+Arrows'], about: '⌫ then deletes whole rows or columns' },
    ],
  },
  {
    title: 'Home',
    about: 'Single keys on the Home.',
    rows: [
      { what: 'Next row', combos: ['KeyJ'], about: '↓ too, once a row is selected' },
      { what: 'Previous row', combos: ['KeyK'], about: '↑ too, once a row is selected' },
      { what: 'Open the row', combos: ['Enter'] },
      { what: 'Add a to-do', combos: ['KeyA'], about: "In today's daily note; end it with !tomorrow 9am to set the day" },
      { what: 'Done: tick the to-do, or close the ask', combos: ['KeyE'] },
      { what: 'Put it off until tomorrow', combos: ['KeyS'], about: 'A to-do is due tomorrow; an ask is snoozed' },
      { what: "Open the to-do's note, or reply where the ask came from", combos: ['KeyR'] },
      { what: 'Today', combos: ['KeyT'], about: "An overdue to-do is due today; an ask goes in today's daily note" },
      { what: 'Not relevant: hide the ask and what is like it', combos: ['KeyN'] },
      { what: 'Undo the last of these', combos: ['Mod+KeyZ'], about: 'While Undo shows' },
    ],
  },
  {
    title: 'Weekly review',
    about: 'Single keys in the Weekly review.',
    rows: [
      { what: 'The week before', combos: ['ArrowLeft'] },
      { what: 'The week after', combos: ['ArrowRight'] },
      { what: 'This week', combos: ['KeyT'] },
    ],
  },
  {
    title: 'Calendar',
    about: 'Single keys in the Calendar.',
    rows: [
      { what: 'Month, week or 3 days', combos: ['KeyM', 'KeyW', 'Digit3'] },
      { what: 'Before', combos: ['ArrowLeft'] },
      { what: 'After', combos: ['ArrowRight'] },
      { what: 'Today', combos: ['KeyT'] },
      { what: 'Move the selected item', combos: ['Alt+Arrows'], about: 'A day sideways, a week up or down' },
    ],
  },
  {
    title: 'An open image',
    about: 'While an image from a note is open.',
    rows: [
      { what: 'The image before', combos: ['ArrowLeft'] },
      { what: 'The image after', combos: ['ArrowRight'] },
      { what: 'Put it back', combos: ['Space'] },
    ],
  },
  {
    title: 'Tasks',
    about: 'Single keys in Tasks.',
    rows: [
      { what: 'Add a to-do', combos: ['KeyN'] },
      { what: 'Move the card to the next column', combos: ['Alt+ArrowLeft', 'Alt+ArrowRight'], about: 'On a board' },
      { what: 'Select more to-dos', combos: ['Shift+ArrowUp', 'Shift+ArrowDown'], about: 'From a row of a list; ⌘A or Ctrl+A then takes them all, Esc lets go' },
      { what: 'Mark the selected to-dos done', combos: ['KeyE'] },
      { what: 'Move the selected to-dos to today', combos: ['KeyT'] },
      { what: 'Move the selected to-dos to tomorrow', combos: ['KeyS'] },
      { what: 'Undo', combos: ['Mod+KeyZ'], about: 'While Undo shows' },
    ],
  },
  {
    title: 'Inbox',
    about: 'Single keys in the Inbox.',
    rows: [
      { action: 'inboxNext', about: 'The arrows move too' },
      { action: 'inboxPrev' },
      { action: 'inboxType' },
      { action: 'inboxLink' },
      { action: 'inboxArchive' },
      { action: 'inboxCapture' },
      { what: 'Undo', combos: ['Mod+KeyZ'] },
    ],
  },
];

const LABEL = Object.fromEntries(ACTIONS.map((a) => [a.id, a.label])) as Record<ActionId, string>;

/** A row as the sheet shows it: each way to type it, as keycaps. */
export interface SheetRow { what: string; about?: string; keys: string[][]; changeable: boolean; typed: boolean }
export interface SheetGroup { title: string; about?: string; rows: SheetRow[] }

function shown(row: Row, mac: boolean): SheetRow {
  if ('action' in row) return { what: LABEL[row.action], about: row.about, keys: [comboParts(keysFor(row.action), mac)], changeable: true, typed: false };
  if ('typed' in row) return { what: row.what, about: row.about, keys: row.typed.map((t) => [t]), changeable: false, typed: true };
  return { what: row.what, about: row.about, keys: row.combos.map((c) => comboParts(c, mac)), changeable: false, typed: false };
}

/** The sheet's groups with the keys of now: the person's own for a changeable shortcut. */
export function shortcutSheet({ web, mac }: { web: boolean; mac: boolean }): SheetGroup[] {
  return GROUPS.filter((g) => !(web && g.desktop)).map((g) => ({ title: g.title, about: g.about, rows: g.rows.map((r) => shown(r, mac)) }));
}

/** The rows where every word of `query` starts a word of their group, text or keys (⌘K, ctrl+k, "row above"), so
 *  "row" finds rows, not arrows; empty groups go. */
export function filterSheet(groups: SheetGroup[], query: string): SheetGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return groups;
  const wordsOf = (g: SheetGroup, r: SheetRow) =>
    [g.title, r.what, r.about ?? '', ...r.keys.map((caps) => caps.join('')), ...r.keys.map((caps) => caps.join('+'))].join(' ').toLowerCase().split(/\s+/);
  const fits = (g: SheetGroup, r: SheetRow) => {
    const own = wordsOf(g, r);
    return words.every((w) => own.some((o) => o.startsWith(w)));
  };
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => fits(g, r)) })).filter((g) => g.rows.length > 0);
}
