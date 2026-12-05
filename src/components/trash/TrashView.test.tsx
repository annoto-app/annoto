import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { TrashView } from './TrashView';
import { TrashToast, UNDO_MS } from './TrashToast';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

const toasts = () => screen.getByLabelText('Notifications');

let current: ViewTarget | null = null;
function NavProbe() { current = useNav().currentTarget; return null; }

async function setup(titles: string[]) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store: WorkspaceStore = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const ids: string[] = [];
  for (const t of titles) {
    const id = await store.getState().createObjectTitled(t);
    await store.getState().deleteObject(id);
    ids.push(id);
  }
  return { store, ids };
}

function renderWith(store: WorkspaceStore, ui: React.ReactNode) {
  return render(
    <NavProvider initial={{ kind: 'trash' }}>
      <NavProbe />
      <WorkspaceProvider store={store}>{ui}</WorkspaceProvider>
    </NavProvider>,
  );
}

afterEach(() => vi.useRealTimers());

describe('TrashView', () => {
  it('says the Trash is empty when nothing was deleted', async () => {
    const { store } = await setup([]);
    renderWith(store, <TrashView />);
    expect(screen.getByText('Trash is empty')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Empty trash' })).toBeNull();
  });

  it('lists deleted objects, newest first, with their type', async () => {
    const { store } = await setup(['Harbor', 'Orion']);
    renderWith(store, <TrashView />);
    const items = within(screen.getByRole('list', { name: 'Deleted objects' })).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.ibx-item__t')?.textContent)).toEqual(['Orion', 'Harbor']);
    expect(items[0].textContent).toContain('Page · Deleted just now');
  });

  it('Restore brings the object back and offers to open it', async () => {
    const { store, ids } = await setup(['Harbor']);
    renderWith(store, <TrashView />);
    fireEvent.click(screen.getByRole('button', { name: 'Restore Harbor' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Restored “Harbor”.');
    expect(store.getState().objects.some((o) => o.id === ids[0])).toBe(true);
    expect(screen.getByText('Trash is empty')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(current).toEqual({ kind: 'object', objectId: ids[0] });
  });

  it('asks before deleting one object for good; Cancel keeps it', async () => {
    const { store } = await setup(['Harbor']);
    renderWith(store, <TrashView />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Harbor for good' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(store.getState().trash).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Harbor for good' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(store.getState().trash).toEqual([]));
  });

  it('Empty trash asks first, then deletes everything for good', async () => {
    const { store } = await setup(['Harbor', 'Orion']);
    renderWith(store, <TrashView />);
    fireEvent.click(screen.getByRole('button', { name: 'Empty trash' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Delete 2 objects for good' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Empty trash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 2 objects for good' }));
    await waitFor(() => expect(screen.getByText('Trash is empty')).toBeInTheDocument());
    expect(store.getState().trash).toEqual([]);
  });
});

describe('TrashToast', () => {
  afterEach(() => useToasts.setState({ toasts: [] }));

  it('offers Undo after a delete, and Undo restores the object', async () => {
    const { store, ids } = await setup(['Harbor']);
    renderWith(store, <><TrashToast /><Toaster /></>);
    expect(toasts()).toHaveTextContent('Moved “Harbor” to Trash');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(store.getState().objects.some((o) => o.id === ids[0])).toBe(true));
    expect(toasts()).toBeEmptyDOMElement();
  });

  it('goes away on its own, and comes back for the next delete', async () => {
    vi.useFakeTimers();
    const { store } = await setup(['Harbor']);
    renderWith(store, <><TrashToast /><Toaster /></>);
    expect(toasts()).toHaveTextContent('Moved “Harbor” to Trash');
    act(() => { vi.advanceTimersByTime(UNDO_MS); });
    expect(toasts()).toBeEmptyDOMElement();
    vi.useRealTimers();
    const id = await act(() => store.getState().createObjectTitled('Orion'));
    await act(() => store.getState().deleteObject(id));
    expect(toasts()).toHaveTextContent('Moved “Orion” to Trash');
  });
});
