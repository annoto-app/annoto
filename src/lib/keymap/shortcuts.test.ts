// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { ACTIONS, resetKeys, setKeys } from './keymap';
import { filterSheet, shortcutSheet, type SheetGroup } from './shortcuts';

const row = (groups: SheetGroup[], what: string) => groups.flatMap((g) => g.rows).find((r) => r.what === what);
const titles = (groups: SheetGroup[]) => groups.map((g) => g.title);

beforeEach(() => {
  localStorage.clear();
  resetKeys();
});

describe('shortcutSheet', () => {
  it('groups the shortcuts as the keyboard guide does; the web build has no launcher or dictation', () => {
    expect(titles(shortcutSheet({ web: false, mac: true }))).toEqual(['Anywhere in Annoto', 'From any app', 'Writing', 'Tables', 'Home', 'Weekly review', 'Calendar', 'An open image', 'Tasks', 'Inbox']);
    const web = shortcutSheet({ web: true, mac: true });
    expect(titles(web)).not.toContain('From any app');
    expect(row(web, 'Dictate')).toBeUndefined();
  });

  it('lists every shortcut a person can change, with the keys they chose', () => {
    const sheet = shortcutSheet({ web: false, mac: true });
    for (const a of ACTIONS) expect(row(sheet, a.label), a.id).toMatchObject({ changeable: true });
    expect(row(sheet, 'Keyboard shortcuts')?.keys).toEqual([['⌘', '/']]);
    setKeys('search', 'Mod+KeyP');
    expect(row(shortcutSheet({ web: false, mac: true }), 'Search or create')?.keys).toEqual([['⌘', 'P']]);
  });

  it('writes the keys the way this computer names them', () => {
    const mac = shortcutSheet({ web: false, mac: true });
    const pc = shortcutSheet({ web: false, mac: false });
    expect(row(mac, 'Add a row above')?.keys).toEqual([['⌘', '⌥', '↑']]);
    expect(row(pc, 'Add a row above')?.keys).toEqual([['Ctrl', 'Alt', '↑']]);
    expect(row(pc, 'Keyboard shortcuts')?.keys).toEqual([['Ctrl', '/']]);
    expect(row(pc, 'Find and replace in the note')).toMatchObject({ keys: [['Ctrl', 'F']], changeable: false });
  });

  it('shows what is typed in a note as typed, each way to type it', () => {
    const sheet = shortcutSheet({ web: false, mac: true });
    expect(row(sheet, 'Link an object')?.keys).toEqual([['[['], ['@']]);
    expect(row(sheet, 'Headings')?.keys).toEqual([['#'], ['##'], ['###']]);
  });
});

describe('filterSheet', () => {
  const sheet = () => shortcutSheet({ web: false, mac: true });

  it('keeps the rows whose words or keys hold every word typed, and drops empty groups', () => {
    const found = filterSheet(sheet(), 'row above');
    expect(titles(found)).toEqual(['Tables']);
    expect(found[0].rows.map((r) => r.what)).toEqual(['Add a row above']);
    expect(filterSheet(sheet(), 'row').flatMap((g) => g.rows).map((r) => r.what)).not.toContain('Next item'); // "The arrows move too"
    expect(filterSheet(sheet(), '⌘k').flatMap((g) => g.rows).map((r) => r.what)).toEqual(['Search or create']);
    expect(filterSheet(shortcutSheet({ web: false, mac: false }), 'ctrl+k').flatMap((g) => g.rows).map((r) => r.what)).toEqual(['Search or create']);
  });

  it('a group title finds the whole group; an empty search keeps everything; no match leaves nothing', () => {
    expect(filterSheet(sheet(), 'inbox').find((g) => g.title === 'Inbox')?.rows).toHaveLength(sheet().find((g) => g.title === 'Inbox')!.rows.length);
    expect(filterSheet(sheet(), '  ')).toEqual(sheet());
    expect(filterSheet(sheet(), 'zzz')).toEqual([]);
  });
});
