import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { runToastAction, useToasts } from '../toast/toastStore';
import { renderStudio } from './studioHarness';

const undo = () => act(() => { runToastAction(useToasts.getState().toasts.at(-1)!.id); });
const field = (name: string) => screen.getByRole('textbox', { name });
const type = (el: HTMLElement, value: string) => { fireEvent.focus(el); fireEvent.change(el, { target: { value } }); fireEvent.blur(el); };
const menu = (button: string, item: string) => {
  fireEvent.click(screen.getByRole('button', { name: button }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
afterEach(() => act(() => useToasts.setState({ toasts: [] })));

const status = { id: 'p1', name: 'Status', kind: 'label' as const, choices: ['Todo', 'Doing', 'Done'] };
const due = { id: 'p2', name: 'Due', kind: 'date' as const };
const book = { name: 'Book', icon: '📕', color: 'blue', properties: [status, due] };

describe('the list of types', () => {
  it('says what each type is made of and opens its page; the bar leads back', async () => {
    const studio = await renderStudio([book]);
    const row = screen.getByRole('button', { name: 'Book' }).closest('li')!;
    expect(row).toHaveTextContent('Status, Due');
    expect(row).toHaveTextContent('0 objects');
    expect(screen.getByRole('button', { name: 'Page' }).closest('li')).toHaveTextContent('Built-in');
    fireEvent.click(screen.getByRole('button', { name: 'Book' }));
    expect(studio.where()).toMatchObject({ section: 'types', typeId: studio.type('Book').id });
    expect(field('Type name')).toHaveValue('Book');
    fireEvent.click(screen.getByRole('button', { name: 'Types' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Types' })).toBeInTheDocument();
  });

  it('makes a new type from its name, in a color no other type wears, and opens it', async () => {
    const studio = await renderStudio([book]);
    fireEvent.click(screen.getByRole('button', { name: 'New type' }));
    const form = screen.getByRole('dialog', { name: 'New type' });
    expect(within(form).getByRole('button', { name: 'Create type' })).toBeDisabled();
    const worn = studio.store.getState().objectTypes.map((t) => t.color);
    fireEvent.change(within(form).getByRole('textbox', { name: 'Type name' }), { target: { value: ' Recipe ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create type' }));
    await waitFor(() => expect(field('Type name')).toHaveValue('Recipe'));
    expect(studio.type('Recipe').icon).toBe('box');
    expect(worn).not.toContain(studio.type('Recipe').color);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe("a type's page", () => {
  it('renames the type as the name is left; an emptied name or Esc keeps the old one', async () => {
    const { type: get, store } = await renderStudio([book], { type: 'Book' });
    type(field('Type name'), '  ');
    expect(field('Type name')).toHaveValue('Book');
    fireEvent.change(field('Type name'), { target: { value: 'Nope' } });
    field('Type name').focus();
    fireEvent.keyDown(field('Type name'), { key: 'Escape' });
    expect(field('Type name')).toHaveValue('Book');
    type(field('Type name'), 'Novel');
    expect(field('Type name')).toHaveValue('Novel'); // no flash of the old name while it saves
    await waitFor(() => expect(get('Novel').properties).toHaveLength(2));
    expect(store.getState().objectTypes.some((t) => t.name === 'Book' || t.name === 'Nope')).toBe(false);
  });

  it('changes the color and the icon at once, and keeps an emoji pickable', async () => {
    const { type: get } = await renderStudio([book], { type: 'Book' });
    fireEvent.click(screen.getByRole('button', { name: 'Color and icon' }));
    const panel = screen.getByRole('dialog', { name: 'Color and icon' });
    expect(within(panel).getByRole('button', { name: '📕' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(panel).getByRole('button', { name: 'red' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'star' }));
    await waitFor(() => expect(get('Book')).toMatchObject({ color: 'red', icon: 'star' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'No color' }));
    await waitFor(() => expect(get('Book').color).toBeNull());
  });

  it('opens the color and icon panel on the color worn, and Esc gives the focus back', async () => {
    await renderStudio([book], { type: 'Book' });
    const badge = screen.getByRole('button', { name: 'Color and icon' });
    fireEvent.click(badge);
    const worn = within(screen.getByRole('dialog', { name: 'Color and icon' })).getByRole('button', { name: 'blue' });
    expect(worn).toHaveFocus();
    fireEvent.keyDown(worn, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(badge).toHaveFocus();
  });

  it('saves a name still being typed when the page is left by a shortcut', async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    field('Type name').focus();
    fireEvent.change(field('Type name'), { target: { value: 'Novel' } });
    studio.close();
    await waitFor(() => expect(studio.type('Novel').properties).toHaveLength(2));
  });

  it('shows the name another device gives it, also the one it had before', async () => {
    const { type: get, store } = await renderStudio([book], { type: 'Book' });
    type(field('Type name'), 'Novel');
    await waitFor(() => expect(get('Novel')).toBeDefined());
    await act(() => store.getState().updateType(get('Novel').id, { name: 'Book' }));
    expect(field('Type name')).toHaveValue('Book');
  });

  it('leaves a built-in type as it is, but for its templates and collections', async () => {
    await renderStudio([], { type: 'Page' });
    expect(screen.getByRole('heading', { level: 2, name: 'Page' })).toBeInTheDocument();
    expect(screen.getByText(/^Built-in/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Type name' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add property' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More for this type' })).toBeNull();
    expect(screen.getByRole('button', { name: 'New template' })).toBeInTheDocument();
  });

  it('asks before it deletes a type, then goes back to the list', async () => {
    const { store } = await renderStudio([book], { type: 'Book' });
    menu('More for this type', 'Delete type…');
    const ask = screen.getByRole('alertdialog');
    expect(store.getState().objectTypes.some((t) => t.name === 'Book')).toBe(true);
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete type' }));
    await waitFor(() => expect(store.getState().objectTypes.some((t) => t.name === 'Book')).toBe(false));
    expect(screen.getByRole('heading', { level: 2, name: 'Types' })).toBeInTheDocument();
  });

  it('says why a type that still has objects stays', async () => {
    const { store, type: get } = await renderStudio([book], { type: 'Book' });
    await act(async () => { await store.getState().createObject(get('Book').id, 'Dune'); });
    menu('More for this type', 'Delete type…');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(useToasts.getState().toasts.at(-1)?.text).toBe('Book still has 1 object. Move or delete them first.');
  });
});

describe("a type's properties", () => {
  const names = (studio: Awaited<ReturnType<typeof renderStudio>>) => studio.type('Book').properties.map((p) => p.name);

  it('saves a new property once it has a name, with the kind picked before', async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    const row = screen.getAllByRole('textbox', { name: 'Property name' }).at(-1)!.closest('li')!;
    fireEvent.change(within(row).getByRole('combobox', { name: 'Property kind' }), { target: { value: 'object' } });
    fireEvent.change(within(row).getByRole('combobox', { name: 'Target type' }), { target: { value: studio.type('Page').id } });
    expect(names(studio)).toEqual(['Status', 'Due']);
    type(within(row).getByRole('textbox', { name: 'Property name' }), 'Sequel');
    await waitFor(() => expect(studio.type('Book').properties[2]).toMatchObject({ name: 'Sequel', kind: 'object', targetTypeId: studio.type('Page').id }));
    await waitFor(() => expect(within(row).getByRole('button', { name: 'More for Sequel' })).toBeInTheDocument());
    expect(row).toBeInTheDocument(); // the same row, so a kind menu opened straight from the name is not closed by the save
  });

  it('removes a property added a moment ago for good, and leaves the focus in the list', async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    type(screen.getAllByRole('textbox', { name: 'Property name' }).at(-1)!, 'Sequel');
    await waitFor(() => expect(names(studio)).toEqual(['Status', 'Due', 'Sequel']));
    menu('More for Sequel', 'Remove property');
    await waitFor(() => expect(names(studio)).toEqual(['Status', 'Due']));
    expect(screen.getAllByRole('textbox', { name: 'Property name' })).toHaveLength(2);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add property' })).toHaveFocus());
  });

  it('drops a new property on Esc', async () => {
    await renderStudio([book], { type: 'Book' });
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    fireEvent.keyDown(screen.getAllByRole('textbox', { name: 'Property name' }).at(-1)!, { key: 'Escape' });
    expect(screen.getAllByRole('textbox', { name: 'Property name' })).toHaveLength(2);
  });

  it('keeps both edits when a name is left by changing another control', async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    const [first] = screen.getAllByRole('textbox', { name: 'Property name' });
    act(() => {
      type(first, 'State');
      fireEvent.change(screen.getAllByRole('combobox', { name: 'Property kind' })[1], { target: { value: 'text' } });
    });
    await waitFor(() => expect(studio.type('Book').properties).toMatchObject([{ name: 'State' }, { name: 'Due', kind: 'text' }]));
  });

  it('removes a property, and Undo puts it back in its place', async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    menu('More for Status', 'Remove property');
    await waitFor(() => expect(names(studio)).toEqual(['Due']));
    undo();
    await waitFor(() => expect(studio.type('Book').properties).toEqual([status, due]));
  });

  it('changes the order from the menu, with Alt and the arrows, and by dragging', async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    expect(within(screen.getByRole('list', { name: 'Properties' })).queryByRole('menuitem', { name: 'Move up' })).toBeNull();
    menu('More for Status', 'Move down');
    await waitFor(() => expect(names(studio)).toEqual(['Due', 'Status']));
    const last = screen.getAllByRole('textbox', { name: 'Property name' })[1];
    last.focus();
    fireEvent.keyDown(last, { key: 'ArrowUp', altKey: true });
    await waitFor(() => expect(names(studio)).toEqual(['Status', 'Due']));
    expect(last).toHaveFocus();
    const rows = screen.getAllByRole('textbox', { name: 'Property name' }).map((el) => el.closest('li')!);
    const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(rows[1].querySelector('[draggable]')!, { dataTransfer });
    fireEvent.dragOver(rows[0], { dataTransfer, clientY: -1 });
    fireEvent.drop(rows[0], { dataTransfer });
    await waitFor(() => expect(names(studio)).toEqual(['Due', 'Status']));
  });

  it("adds, removes and orders a label's choices", async () => {
    const studio = await renderStudio([book], { type: 'Book' });
    const choices = () => studio.type('Book').properties[0].choices;
    const add = field('Add a choice');
    fireEvent.change(add, { target: { value: 'Later' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    await waitFor(() => expect(choices()).toEqual(['Todo', 'Doing', 'Done', 'Later']));
    fireEvent.change(add, { target: { value: 'Todo, Never' } }); // a pasted list; what is there already stays once
    await waitFor(() => expect(choices()).toEqual(['Todo', 'Doing', 'Done', 'Later', 'Never']));
    fireEvent.click(screen.getByRole('button', { name: 'Remove choice Doing' }));
    await waitFor(() => expect(choices()).toEqual(['Todo', 'Done', 'Later', 'Never']));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Remove choice Done' }), { key: 'ArrowLeft', altKey: true });
    await waitFor(() => expect(choices()).toEqual(['Done', 'Todo', 'Later', 'Never']));
    expect(names(studio)).toEqual(['Status', 'Due']);
  });
});
