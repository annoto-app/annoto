import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTestClient } from '../../../lib/db/testClient';
import { createRepos } from '../../../lib/db/index';
import { runMigrations } from '../../../lib/db/migrations';
import type { CollectionDef } from '../../../lib/collections/types';
import { createWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useWorkspaceSelector, WorkspaceProvider } from '../../../stores/WorkspaceContext';
import { Toaster } from '../../toast/Toaster';
import { useToasts } from '../../toast/toastStore';
import { CollectionEmbed } from '../CollectionEmbed';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = await repos.objectTypes.create({
    name: 'Letter',
    properties: [
      { id: 'note', name: 'Note', kind: 'text' },
      { id: 'stage', name: 'Stage', kind: 'label', choices: ['Draft', 'Sent'] },
      { id: 'read', name: 'Read', kind: 'checkbox' },
      { id: 'sent', name: 'Sent on', kind: 'date' },
      { id: 'about', name: 'About', kind: 'object' },
      { id: 'pages', name: 'Pages', kind: 'number' },
    ],
  });
  const made = (await repos.objects.create({ typeId: page.id, title: 'Deep Work' })).id;
  const store = createWorkspaceStore(repos, page.id);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const def = {
    id: 'c', name: 'Pages', source: { entity: 'objects', typeIds: [page.id] }, filter: { id: 'g', op: 'and', rules: [] },
    views: [{ id: 'v', name: 'Table', surface: 'table', cols: ['title', 'type', 'note', 'stage', 'read', 'sent', 'about', 'pages'] }],
  } as unknown as CollectionDef;
  const opened: string[] = [];
  function Table() {
    useWorkspaceSelector((s) => s.objects);
    return <CollectionEmbed def={def} current={null} onNavigate={(id) => opened.push(id)} />;
  }
  render(<WorkspaceProvider store={store}><Table /><Toaster /></WorkspaceProvider>);
  const object = () => store.getState().objects.find((o) => o.id === made)!;
  return { store, object, opened, made };
}

const cell = (col: string) => document.querySelector<HTMLElement>(`.app-tr:not(.app-tr--head) [data-col="${col}"]`)!;
const key = (k: string, init: KeyboardEventInit = {}) => act(async () => { fireEvent.keyDown(document.activeElement!, { key: k, ...init }); });
const stops = () => [...screen.getByRole('grid').querySelectorAll<HTMLElement>('[tabindex], button, input')].filter((el) => el.tabIndex === 0);

beforeEach(() => useToasts.setState({ toasts: [] }));

describe('a table written in', () => {
  it('has one tab stop, and the arrows move it', async () => {
    await setup();
    expect(stops()).toEqual([cell('title')]);
    act(() => cell('title').focus());
    await key('ArrowRight');
    await key('ArrowRight');
    expect(cell('note')).toHaveFocus();
    expect(stops()).toEqual([cell('note')]);
    await key('ArrowUp');
    expect(document.activeElement).toHaveAttribute('role', 'columnheader');
  });

  it('edits on Enter, saves on Tab going right, and Undo takes it back', async () => {
    const { object } = await setup();
    act(() => cell('note').focus());
    await key('Enter');
    const field = screen.getByRole('textbox', { name: 'Note' });
    fireEvent.change(field, { target: { value: 'Second reading' } });
    await key('Tab');
    await waitFor(() => expect(object().properties?.note).toBe('Second reading'));
    await waitFor(() => expect(cell('stage')).toHaveFocus());
    expect(screen.getByText('Note changed')).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Undo/ })));
    await waitFor(() => expect(object().properties?.note ?? null).toBeNull());
  });

  it('cancels on Esc and keeps the cell', async () => {
    const { object } = await setup();
    act(() => cell('title').focus());
    await key('Enter');
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Other' } });
    await key('Escape');
    await waitFor(() => expect(cell('title')).toHaveFocus());
    expect(object().title).toBe('Deep Work');
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('picks a label, and cycles a checkbox', async () => {
    const { object } = await setup();
    act(() => cell('stage').focus());
    await key('Enter');
    fireEvent.change(screen.getByRole('combobox', { name: 'Stage' }), { target: { value: 'sen' } });
    await key('Enter');
    await waitFor(() => expect(object().properties?.stage).toBe('Sent'));
    await waitFor(() => expect(cell('stage')).toHaveFocus());
    act(() => cell('read').focus());
    await key(' ');
    await waitFor(() => expect(object().properties?.read).toBe('doing'));
  });

  it('writes a date and a link with the editors the object page uses', async () => {
    const { object, made } = await setup();
    act(() => cell('sent').focus());
    await key('Enter');
    fireEvent.change(screen.getByRole('textbox', { name: 'Due date' }), { target: { value: 'jan 12' } });
    await key('Enter');
    await waitFor(() => expect(object().properties?.sent).toMatch(/-01-12$/));
    expect(cell('sent')).toHaveFocus();
    act(() => cell('about').focus());
    await key('Enter');
    await key('Enter'); // the one object there is: this one
    await waitFor(() => expect(object().properties?.about).toEqual([made]));
    expect(screen.getByText('About changed')).toBeInTheDocument();
  });

  it('opens the row by its link or by ⌘Enter, and only reads what is computed', async () => {
    const { opened, made } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Deep Work' }));
    act(() => cell('title').focus());
    await key('Enter', { metaKey: true, ctrlKey: true });
    expect(opened).toEqual([made, made]);
    act(() => cell('type').focus());
    await key('Enter');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(cell('type')).toHaveAttribute('aria-readonly', 'true');
  });

  it('opens the row by ⌘Enter from any of its cells', async () => {
    const { opened, made } = await setup();
    act(() => cell('note').focus());
    await key('Enter', { metaKey: true, ctrlKey: true });
    expect(opened).toEqual([made]);
  });

  it.each(['Enter', 'blur'])('keeps the number when what was typed is not one (%s)', async (way) => {
    const { store, object, made } = await setup();
    await act(async () => store.getState().setPropertyValue(made, 'pages', 296));
    act(() => cell('pages').focus());
    await key('Enter');
    const field = screen.getByRole('spinbutton', { name: 'Pages' });
    // What a browser says of "12e": no value, and that the text in the field is bad.
    fireEvent.change(field, { target: { value: '' } });
    Object.defineProperty(field, 'validity', { value: { badInput: true } });
    if (way === 'Enter') await key('Enter');
    else await act(async () => (field as HTMLInputElement).blur());
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
    expect(object().properties?.pages).toBe(296);
  });

  it('writes nothing over a value that changed elsewhere while its editor was open', async () => {
    const { store, object, made } = await setup();
    await act(async () => store.getState().setPropertyValue(made, 'pages', 296));
    act(() => cell('pages').focus());
    await key('Enter');
    await act(async () => store.getState().setPropertyValue(made, 'pages', 304));
    await key('Enter');
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
    expect(object().properties?.pages).toBe(304);
  });

  it('typing the name of a linked object does not take its link off', async () => {
    const { store, object, made } = await setup();
    await act(async () => store.getState().setPropertyValue(made, 'about', [made]));
    act(() => cell('about').focus());
    await key('Enter');
    fireEvent.change(screen.getByRole('combobox', { name: 'Find About' }), { target: { value: 'deep' } });
    expect(screen.getByText('“deep” is linked already')).toBeInTheDocument();
    await key('Enter');
    await key('Tab');
    expect(object().properties?.about).toEqual([made]);
    // With nothing typed the linked ones are listed, and choosing one takes it off.
    act(() => cell('about').focus());
    await key('Enter');
    fireEvent.click(screen.getByRole('option', { name: /Deep Work/ }));
    await waitFor(() => expect(object().properties?.about ?? []).toEqual([]));
  });

  it('Tab walks the buttons of a date picker, and saves a day that was typed', async () => {
    const { object } = await setup();
    act(() => cell('sent').focus());
    await key('Enter');
    const field = screen.getByRole('textbox', { name: 'Due date' });
    // Not prevented: the browser moves on to the picker's own buttons.
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(true);
    const tomorrow = screen.getByRole('button', { name: 'Tomorrow' });
    act(() => tomorrow.focus());
    expect(fireEvent.keyDown(tomorrow, { key: 'Tab' })).toBe(true);
    act(() => field.focus());
    fireEvent.change(field, { target: { value: 'jan 12' } });
    await key('Tab');
    await waitFor(() => expect(object().properties?.sent).toMatch(/-01-12$/));
    expect(cell('about')).toHaveFocus();
  });
});
