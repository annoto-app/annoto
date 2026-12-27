import { describe, it, expect } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderStudio } from './studioHarness';

const openPage = () => renderStudio([], { type: 'Page' });
const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add collection' }));

describe("a type's collections", () => {
  it('shows them on a type, not on the list', async () => {
    await openPage();
    expect(screen.getByRole('region', { name: 'Collections' })).toBeInTheDocument();
    document.body.innerHTML = '';
    await renderStudio();
    expect(screen.queryByRole('region', { name: 'Collections' })).toBeNull();
  });

  it('a new one belongs to the type, stays out of the sidebar and opens to be filled in', async () => {
    const { store, type } = await openPage();
    add();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Collection name' })).toHaveValue('New collection'));
    expect(screen.getByText(/match/i)).toBeInTheDocument(); // the filter
    const owned = await store.getState().getContextualDefs(type('Page').id);
    expect(owned.map((d) => d.name)).toEqual(['New collection']);
    expect(store.getState().collectionDefs.map((d) => d.name)).not.toContain('New collection');
  });

  it('is renamed as it is typed', async () => {
    const { store, type } = await openPage();
    add();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Collection name' }), { target: { value: 'Mentioned in' } });
    await waitFor(async () => expect((await store.getState().getContextualDefs(type('Page').id)).map((d) => d.name)).toEqual(['Mentioned in']));
  });

  it('is deleted from its menu', async () => {
    await openPage();
    add();
    fireEvent.click(await screen.findByRole('button', { name: 'More for New collection' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete collection' }));
    await waitFor(() => expect(screen.queryByText('New collection')).toBeNull());
  });
});
