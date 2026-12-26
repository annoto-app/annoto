import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { targetKey } from '../../lib/nav/target';
import { TypeView } from './TypeView';

function Where() {
  return <output data-testid="where">{targetKey(useNav().currentTarget)}</output>;
}

async function setup(books: [title: string, rating: number | null][]) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  const st = store.getState;
  const book = await st().createType({ name: 'Book', icon: 'book', color: 'amber' });
  await st().updateType(book, { properties: [{ id: 'rating', name: 'Rating', kind: 'number' }] });
  await st().loadObjectTypes();
  for (const [title, rating] of books) {
    const id = await st().createObject(book, title);
    if (rating !== null) await st().setPropertyValue(id, 'rating', rating);
  }
  await st().loadObjects();
  render(<NavProvider><WorkspaceProvider store={store}><Where /><TypeView target={{ kind: 'type', typeId: book }} /></WorkspaceProvider></NavProvider>);
  return { store, book };
}
const titles = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent);
const where = () => screen.getByTestId('where').textContent;

describe('TypeView', () => {
  it('lists the type\'s objects and sorts by a column, the ones without a value last both ways', async () => {
    await setup([['Dune', 5], ['Emma', 3], ['Ulysses', null]]);
    const rating = screen.getByRole('button', { name: 'Rating' });
    fireEvent.click(rating);
    expect(titles()).toEqual(['Emma', 'Dune', 'Ulysses']);
    expect(rating.closest('[role=columnheader]')).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(rating);
    expect(titles()).toEqual(['Dune', 'Emma', 'Ulysses']);
  });

  it('finds by title; ↵ opens the first', async () => {
    const { store } = await setup([['Città invisibili', null], ['Dune', null]]);
    const field = screen.getByRole('searchbox', { name: 'Find in Books' });
    fireEvent.change(field, { target: { value: 'citta' } });
    expect(titles()).toEqual(['Città invisibili']);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(where()).toBe(`object:${store.getState().objects.find((o) => o.title.startsWith('Citt'))!.id}`);
  });

  it('makes one with the title nothing matched', async () => {
    const { store } = await setup([['Dune', null]]);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Emma' } });
    fireEvent.click(screen.getByRole('button', { name: /New Book “Emma”/ }));
    await waitFor(() => expect(store.getState().objects.some((o) => o.title === 'Emma')).toBe(true));
  });

  it('says there are none yet, and starts one', async () => {
    await setup([]);
    expect(screen.getByText('No books yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New Book' })).toHaveLength(2);
  });

  it('becomes a collection of the same objects', async () => {
    const { store, book } = await setup([['Dune', 5]]);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save as collection' }));
    await waitFor(() => expect(where()).toMatch(/^collection:/));
    expect(store.getState().collectionDefs.find((d) => d.name === 'Books')).toMatchObject({ icon: 'book', color: 'amber', source: { entity: 'object', typeIds: [book] } });
  });
});
