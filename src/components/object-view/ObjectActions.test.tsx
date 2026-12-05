import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider, useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { ObjectActions } from './ObjectActions';
import { closeVersionHistory, useVersionHistory } from '../history/historyStore';

let captured: ViewTarget | null = null;
function NavProbe() {
  captured = useNav().currentTarget;
  return null;
}

/** The actions for the object the store holds under `id`, re-rendered as the store changes. */
function Live({ id, onConvert }: { id: string; onConvert: () => void }) {
  const object = useWorkspaceSelector((s) => s.objects.find((o) => o.id === id));
  return object ? <ObjectActions object={object} onConvert={onConvert} /> : null;
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const id = await store.getState().createObject(pageTypeId, 'Launch plan');
  const onConvert = vi.fn();
  render(
    <NavProvider initial={{ kind: 'object', objectId: id }}>
      <NavProbe />
      <WorkspaceProvider store={store}>
        <Live id={id} onConvert={onConvert} />
      </WorkspaceProvider>
    </NavProvider>,
  );
  return { store, id, onConvert };
}

function mockClipboard(writeText: () => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More' }));
const menuItem = (name: string) => screen.getByRole('menuitem', { name });

afterEach(() => {
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

describe('ObjectActions', () => {
  it('the star adds the object to the favorites and takes it out again', async () => {
    const { store, id } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add to favorites' }));
    await waitFor(() => expect(store.getState().objects.find((o) => o.id === id)?.favoritePosition).toBe(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from favorites' }));
    await waitFor(() => expect(store.getState().objects.find((o) => o.id === id)?.favoritePosition).toBeNull());
    expect(await screen.findByRole('button', { name: 'Add to favorites' })).toBeInTheDocument();
  });

  it('the More menu offers the object actions, Move to Trash last', async () => {
    await setup();
    openMenu();
    expect(screen.getAllByRole('menuitem').map((el) => el.getAttribute('aria-label') ?? el.textContent?.replace(/⌘L|Ctrl\+L/, '')))
      .toEqual(['Add to favorites', 'Copy link', 'Duplicate', 'Convert type…', 'Version history…', 'Move to Trash']);
  });

  it('Duplicate makes a copy and opens it', async () => {
    const { store, id } = await setup();
    openMenu();
    fireEvent.click(menuItem('Duplicate'));
    await waitFor(() => expect(store.getState().objects).toHaveLength(2));
    const copy = store.getState().objects.find((o) => o.id !== id)!;
    expect(copy.title).toBe('Launch plan (copy)');
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: copy.id }));
  });

  it('Convert type hands over to the conversion dialog', async () => {
    const { onConvert } = await setup();
    openMenu();
    fireEvent.click(menuItem('Convert type…'));
    expect(onConvert).toHaveBeenCalledTimes(1);
  });

  it('Move to Trash removes the object and goes Home', async () => {
    const { store } = await setup();
    openMenu();
    fireEvent.click(menuItem('Move to Trash'));
    await waitFor(() => expect(store.getState().objects).toHaveLength(0));
    await waitFor(() => expect(captured).toEqual({ kind: 'home' }));
  });

  it('⌘L copies a link to the object and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    await setup();
    fireEvent.keyDown(window, { key: 'l', code: 'KeyL', ctrlKey: true }); // Mod: Ctrl off a Mac (jsdom), ⌘ or Ctrl on one
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[[Launch plan]]'));
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied');
  });

  it('Copy link in the menu does the same', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    await setup();
    openMenu();
    fireEvent.click(menuItem('Copy link'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[[Launch plan]]'));
  });

  it('says when the link could not be copied', async () => {
    mockClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    await setup();
    await act(async () => { fireEvent.keyDown(window, { key: 'l', code: 'KeyL', ctrlKey: true }); });
    expect(await screen.findByRole('status')).toHaveTextContent('Could not copy the link');
  });

  it('Version history… opens the history of this object', async () => {
    const { id } = await setup();
    openMenu();
    fireEvent.click(menuItem('Version history…'));
    expect(useVersionHistory.getState().objectId).toBe(id);
    closeVersionHistory();
  });
});
