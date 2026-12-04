import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, createEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { favoritesOf } from '../../lib/favorites/favorites';
import { Sidebar } from './Sidebar';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }

/** The sidebar over a workspace with pages `titles`, the `starred` ones in Favorites in that order. */
async function renderSidebar(titles: string[], starred: string[]) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const ids: Record<string, string> = {};
  for (const t of titles) ids[t] = await store.getState().createObject(pageTypeId, t);
  for (const t of starred) await store.getState().toggleFavorite(ids[t]);
  render(
    <NavProvider>
      <NavProbe />
      <WorkspaceProvider store={store}>
        <Sidebar onOpenSearch={() => {}} />
      </WorkspaceProvider>
    </NavProvider>,
  );
  return { store, ids };
}

const section = () => screen.queryByRole('list', { name: 'Favorites' });
const rows = () => within(section()!).getAllByRole('listitem');
const rowTitles = () => rows().map((r) => within(r).getAllByRole('button')[0].textContent);
const favoriteTitles = (store: WorkspaceStore) => favoritesOf(store.getState().objects).map((o) => o.title);

beforeEach(() => localStorage.removeItem('annoto-sidebar-collapsed'));

describe('Favorites in the sidebar', () => {
  it('is not there until something is starred', async () => {
    await renderSidebar(['Alpha'], []);
    expect(screen.queryByRole('button', { name: 'Favorites' })).toBeNull();
    expect(section()).toBeNull();
  });

  it('lists the starred objects in order, above the Objects section, and opens one on click', async () => {
    const { ids } = await renderSidebar(['Alpha', 'Beta', 'Gamma'], ['Gamma', 'Alpha']);
    expect(rowTitles()).toEqual(['Gamma', 'Alpha']);
    const head = screen.getByRole('button', { name: 'Favorites' });
    expect(head.compareDocumentPosition(screen.getByText('Objects')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Gamma' }));
    expect(captured).toEqual({ kind: 'object', objectId: ids.Gamma });
  });

  it('folds away and stays folded after a reload', async () => {
    await renderSidebar(['Alpha'], ['Alpha']);
    const head = screen.getByRole('button', { name: 'Favorites' });
    expect(head).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(section()).toBeNull());
    expect(JSON.parse(localStorage.getItem('annoto-sidebar-collapsed') ?? '{}')).toMatchObject({ favorites: true });
  });

  it('the star on a row takes the object out of the favorites', async () => {
    const { store } = await renderSidebar(['Alpha', 'Beta'], ['Alpha', 'Beta']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Alpha from favorites' }));
    await waitFor(() => expect(favoriteTitles(store)).toEqual(['Beta']));
    expect(rowTitles()).toEqual(['Beta']);
  });

  it('reorders by drag and drop', async () => {
    const { store } = await renderSidebar(['Alpha', 'Beta', 'Gamma'], ['Alpha', 'Beta', 'Gamma']);
    const [alpha, , gamma] = rows();
    const dataTransfer = { setData: () => {}, effectAllowed: 'none', dropEffect: 'none' };
    // jsdom has no DragEvent, so the pointer's height is set by hand. Its rows have no height: any pointer
    // below their top is in the lower half, so this drops after Gamma.
    const pointerAt = (ev: Event) => Object.defineProperty(ev, 'clientY', { value: 10 });
    fireEvent.dragStart(alpha, { dataTransfer });
    fireEvent(gamma, pointerAt(createEvent.dragOver(gamma, { dataTransfer })));
    expect(gamma).toHaveClass('is-drop-after');
    fireEvent(gamma, pointerAt(createEvent.drop(gamma, { dataTransfer })));
    await waitFor(() => expect(favoriteTitles(store)).toEqual(['Beta', 'Gamma', 'Alpha']));
    expect(rowTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  it('reorders from the keyboard with Alt and the arrows, keeping focus on the moved row', async () => {
    const { store } = await renderSidebar(['Alpha', 'Beta', 'Gamma'], ['Alpha', 'Beta', 'Gamma']);
    const alpha = within(rows()[0]).getByRole('button', { name: 'Alpha' });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(favoriteTitles(store)).toEqual(['Beta', 'Alpha', 'Gamma']));
    await waitFor(() => expect(within(rows()[1]).getByRole('button', { name: 'Alpha' })).toHaveFocus());
  });
});
