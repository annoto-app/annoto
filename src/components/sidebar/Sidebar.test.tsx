import type React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav, useLayout } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { Sidebar } from './Sidebar';
import { runToastAction, useToasts } from '../toast/toastStore';
import { createListenStore, type ListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import { SyncControllerContext } from '../../stores/syncController';
import type { SyncController } from '../../lib/sync/lock';
import { setSidebarHidden } from '../../hooks/useSidebarHidden';
import { stubNarrow } from '../../hooks/testNarrow';

type SidebarExtraProps = Partial<React.ComponentProps<typeof Sidebar>>;

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

/** The web build's sync, idle: enough for the sidebar's status line. */
const idle = { state: 'idle' as const, lastSyncAt: null, pending: 0, error: null };
const webSync = { scheduler: { status: () => idle, subscribe: () => () => {} } } as unknown as SyncController;

async function renderSidebar(extraProps: SidebarExtraProps = {}, listen: ListenStore | null = null, web = false) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjects();
  await store.getState().loadObjectTypes();
  const sidebar = <Sidebar onOpenSearch={() => {}} {...extraProps} />;
  render(
    <SyncControllerContext.Provider value={web ? webSync : null}>
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          {listen ? <ListenProvider store={listen}>{sidebar}</ListenProvider> : sidebar}
        </WorkspaceProvider>
      </NavProvider>
    </SyncControllerContext.Provider>,
  );
  return store;
}

describe('Sidebar', () => {
  it('says where the notes are under its name, once: the sync state when it runs, this computer when it does not', async () => {
    await renderSidebar();
    expect(screen.getByText('On this computer')).toBeInTheDocument();
    cleanup();
    await renderSidebar({}, null, true);
    expect(screen.getAllByText('Not synced yet')).toHaveLength(1);
    expect(screen.queryByText('On this computer')).toBeNull();
  });

  it('Sync settings, from the line under the name, opens Settings › Sync', async () => {
    await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Annoto, On this computer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set up sync' }));
    expect(captured).toEqual({ kind: 'settings', section: 'sync' });
    expect(screen.queryByRole('dialog', { name: 'Sync' })).toBeNull();
  });

  it('the objects section is called Objects, not Types', async () => {
    await renderSidebar();
    expect(screen.getByText('Objects')).toBeInTheDocument();
    expect(screen.queryByText('Types')).toBeNull();
  });

  it('the sidebar resizes from its edge, by keyboard too, and remembers its width', async () => {
    localStorage.removeItem('annoto-sidebar-width');
    await renderSidebar();
    const edge = screen.getByRole('separator', { name: 'Resize sidebar' });
    const nav = screen.getByRole('navigation', { name: 'Objects' });
    expect(edge).toHaveAttribute('aria-valuenow', '264');
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(edge).toHaveAttribute('aria-valuenow', '280');
    expect(nav.style.width).toBe('280px');
    expect(localStorage.getItem('annoto-sidebar-width')).toBe('280');
    fireEvent.keyDown(edge, { key: 'End' });
    expect(edge).toHaveAttribute('aria-valuenow', '420');
    fireEvent.doubleClick(edge);
    expect(edge).toHaveAttribute('aria-valuenow', '264');
  });

  it('a drag on the edge sets the width, within bounds', async () => {
    localStorage.removeItem('annoto-sidebar-width');
    await renderSidebar();
    const edge = screen.getByRole('separator', { name: 'Resize sidebar' });
    fireEvent.pointerDown(edge, { clientX: 264, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 300, pointerId: 1 });
    expect(edge).toHaveAttribute('aria-valuenow', '300');
    fireEvent.pointerMove(edge, { clientX: 150, pointerId: 1 });
    expect(edge).toHaveAttribute('aria-valuenow', '200');
    fireEvent.pointerUp(edge, { pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 350, pointerId: 1 });
    expect(edge).toHaveAttribute('aria-valuenow', '200');
  });

  it('dragged past the left edge it hides, and dragging back in the same gesture reopens it', async () => {
    localStorage.removeItem('annoto-sidebar-width');
    await renderSidebar();
    const nav = screen.getByRole('navigation', { name: 'Objects' });
    const edge = screen.getByRole('separator', { name: 'Resize sidebar' });
    fireEvent.pointerDown(edge, { clientX: 264, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 100, pointerId: 1 });
    expect(nav).toHaveAttribute('inert');
    expect(nav.style.marginLeft).toBe('-264px');
    fireEvent.pointerMove(edge, { clientX: 280, pointerId: 1 });
    expect(nav).not.toHaveAttribute('inert');
    expect(edge).toHaveAttribute('aria-valuenow', '280');
  });

  it('the Objects + starts the new-object flow', async () => {
    const onNewObject = vi.fn();
    await renderSidebar({ onNewObject });
    fireEvent.click(screen.getByRole('button', { name: /new object/i }));
    expect(onNewObject).toHaveBeenCalledOnce();
  });

  it('shows that a recording is running and opens its note', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    const listen = createListenStore({ check: async () => ({ supported: true, model: { state: 'ready' as const }, summaryModel: { state: 'ready' as const }, permissions: { mic: 'granted' as const, call: 'askable' as const } }), checkAudio: async () => {}, onCheck: async () => () => {}, start: async () => {}, stop: async () => {}, status: async () => ({ running: false }), audio: async () => '', onEvent: async () => () => {}, retryModel: async () => {}, resetMic: async () => {}, summaryPart: async () => ({ notes: '', moments: [] }), summaryWhole: async () => ({ summary: '', key_moments: [] }) },
      { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(), storage: null });
    listen.setState({ supported: true, status: 'recording', noteId: 'n2', noteTitle: 'Sync', startedAt: new Date(Date.now() - 65_000).toISOString() });
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><ListenProvider store={listen}><Sidebar /></ListenProvider></WorkspaceProvider></NavProvider>);
    const row = screen.getByRole('button', { name: /^Recording · Sync/ });
    expect(row).toHaveTextContent('1:05');
    fireEvent.click(row);
    expect(captured).toEqual({ kind: 'object', objectId: 'n2' });
  });

  it('Settings replaces Manage types and Manage calendars, and opens Settings', async () => {
    captured = null;
    await renderSidebar();
    expect(screen.queryByRole('button', { name: /Manage (types|calendars)/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Settings/ }));
    expect(captured).toEqual({ kind: 'settings' });
  });

  it('the Settings item wears a dot while recording needs setup', async () => {
    const listen = createListenStore({ check: async () => ({ supported: true, model: { state: 'downloading' as const, progress: 0.4 }, summaryModel: { state: 'missing' as const }, permissions: { mic: 'granted' as const, call: 'askable' as const } }), checkAudio: async () => {}, onCheck: async () => () => {}, start: async () => {}, stop: async () => {}, status: async () => ({ running: false }), audio: async () => '', onEvent: async () => () => {}, retryModel: async () => {}, resetMic: async () => {}, summaryPart: async () => ({ notes: '', moments: [] }), summaryWhole: async () => ({ summary: '', key_moments: [] }) },
      { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(), storage: null });
    await listen.getState().init();
    await renderSidebar({}, listen);
    const item = screen.getByRole('button', { name: /^Settings/ });
    expect(item.querySelector('.an-side__dot')).not.toBeNull();
    expect(item).toHaveAccessibleName('Settings, needs setup');
    act(() => listen.setState({ model: { state: 'ready' }, summaryModel: { state: 'ready' }, callAudio: 'asked' }));
    expect(item.querySelector('.an-side__dot')).toBeNull();
  });

  it('the search bar calls onOpenSearch', async () => {
    const onOpenSearch = vi.fn();
    await renderSidebar({ onOpenSearch });
    fireEvent.click(screen.getByRole('button', { name: /search everything/i }));
    expect(onOpenSearch).toHaveBeenCalled();
  });

  it('the Daily Note button navigates to today\'s day view', async () => {
    captured = null;
    await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /daily note/i }));
    await waitFor(() => expect(captured?.kind).toBe('day'));
  });

  it('daily notes are hidden from the object list', async () => {
    const store = await renderSidebar();
    const dailyNoteTypeId = store.getState().dailyNoteTypeId!;
    await store.getState().createDatedObject(dailyNoteTypeId, '2026-06-06'); // creates a daily
    await store.getState().createPage();             // a normal page
    await waitFor(() => expect(screen.queryByText('2026-06-06')).toBeNull());
  });

  it('inbox captures stay in the Inbox, not under their type', async () => {
    const store = await renderSidebar();
    await act(async () => {
      await store.getState().captureToInbox('Loose thought');
      await store.getState().createPage();
    });
    await waitFor(() => expect(screen.getByText('Untitled')).toBeInTheDocument());
    expect(screen.queryByText('Loose thought')).toBeNull();
  });

  it('the Calendar button switches the view to calendar', async () => {
    captured = null;
    await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    await waitFor(() => expect(captured?.kind).toBe('calendar'));
  });

  it('the Home nav row opens the home view', async () => {
    captured = null;
    await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /home/i }));
    await waitFor(() => expect(captured?.kind).toBe('home'));
  });

  it('the Tasks nav row opens the tasks view (not a query)', async () => {
    captured = null;
    await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /tasks/i }));
    await waitFor(() => expect(captured?.kind).toBe('tasks'));
  });

  it('lists tags and opens a tag view on click', async () => {
    captured = null;
    const store = await renderSidebar();
    await store.getState().createPage();
    const objectId = store.getState().objects[0].id;
    await store.getState().addTag(objectId, 'Reading');
    await store.getState().loadTags();
    fireEvent.click(await screen.findByRole('button', { name: 'Reading' }));
    await waitFor(() => expect(captured?.kind).toBe('tag'));
  });

  it('tag sidebar row is tinted with its own color when set', async () => {
    const store = await renderSidebar();
    await store.getState().createPage();
    const objectId = store.getState().objects[0].id;
    await store.getState().addTag(objectId, 'Fiction');
    await store.getState().loadTags();
    const fictionTag = store.getState().tags.find((t) => t.name === 'Fiction')!;
    await store.getState().setTagColor(fictionTag.id, 'teal');
    const row = await screen.findByRole('button', { name: 'Fiction' });
    expect(row.style.getPropertyValue('--_tint')).toContain('teal');
  });

  it('"New collection" creates a def and opens it', async () => {
    captured = null;
    const store = await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /new collection/i }));
    await waitFor(() => expect(captured?.kind).toBe('collection'));
    expect(store.getState().collectionDefs.some((d) => d.name === 'New collection')).toBe(true);
  });

  it('opens a collection from the sidebar list', async () => {
    captured = null;
    const store = await renderSidebar();
    await store.getState().createCollectionDef('My Coll');
    const btn = await screen.findByRole('button', { name: 'My Coll' });
    fireEvent.click(btn);
    await waitFor(() => expect(captured?.kind).toBe('collection'));
  });

  it('deletes a collection from the sidebar list', async () => {
    const store = await renderSidebar();
    await store.getState().createCollectionDef('Trash Me');
    fireEvent.click(await screen.findByRole('button', { name: 'More for Trash Me' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete collection' }));
    await waitFor(() =>
      expect(store.getState().collectionDefs.some((d) => d.name === 'Trash Me')).toBe(false),
    );
  });

  it('a deleted collection comes back with Undo, with its id, so embeds of it work again', async () => {
    const store = await renderSidebar();
    const id = await store.getState().createCollectionDef('Undo Me');
    fireEvent.click(await screen.findByRole('button', { name: 'More for Undo Me' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete collection' }));
    await waitFor(() => expect(useToasts.getState().toasts.some((t) => t.text === 'Deleted “Undo Me”')).toBe(true));
    expect(store.getState().collectionDefs.some((d) => d.id === id)).toBe(false);
    const toast = useToasts.getState().toasts.find((t) => t.text === 'Deleted “Undo Me”')!;
    expect(toast.action?.label).toBe('Undo');
    act(() => { runToastAction(toast.id); });
    await waitFor(() => expect(store.getState().collectionDefs.some((d) => d.id === id && d.name === 'Undo Me')).toBe(true));
  });

  it('navigates home after deleting the currently-open collection', async () => {
    captured = null;
    const store = await renderSidebar();
    const id = await store.getState().createCollectionDef('Open Then Kill');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Then Kill' }));
    await waitFor(() => expect(captured?.kind).toBe('collection'));
    fireEvent.click(screen.getByRole('button', { name: 'More for Open Then Kill' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete collection' }));
    await waitFor(() => expect(captured?.kind).toBe('home'));
    expect(id).toBeTruthy();
  });

  it('the Inbox nav row opens the inbox view', async () => {
    captured = null;
    await renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /inbox/i }));
    await waitFor(() => expect(captured?.kind).toBe('inbox'));
  });

  it('plain click reuses the active tab; Cmd-click opens a new tab', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjects();
    await store.getState().loadObjectTypes();

    function TabCountProbe() {
      const { tabs } = useLayout();
      return <span data-testid="tabcount">{tabs.length}</span>;
    }

    render(
      <NavProvider>
        <NavProbe />
        <TabCountProbe />
        <WorkspaceProvider store={store}>
          <Sidebar onOpenSearch={() => {}} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    expect(screen.getByTestId('tabcount').textContent).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(screen.getByTestId('tabcount').textContent).toBe('1'); // reuse
    fireEvent.click(screen.getByRole('button', { name: /inbox/i }), { metaKey: true });
    expect(screen.getByTestId('tabcount').textContent).toBe('2'); // new tab
  });
  it('an object row has no one-click delete: its More menu lists the actions, Move to Trash last', async () => {
    const store = await renderSidebar();
    await act(() => store.getState().createObjectTitled('Harbor'));
    expect(screen.queryByRole('button', { name: /delete harbor/i })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'More for Harbor' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent))
      .toEqual(['Open in new tab', 'Add to favorites', 'Copy link', 'Move to Trash']);
  });

  it('a right-click on an object row opens its More menu at the pointer, not the system menu', async () => {
    const store = await renderSidebar();
    await act(() => store.getState().createObjectTitled('Harbor'));
    const row = await screen.findByRole('button', { name: 'Harbor' });
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 });
    act(() => { row.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.getByRole('menu', { name: 'More for Harbor' })).toHaveAttribute('data-anchor', 'point');
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent))
      .toEqual(['Open in new tab', 'Add to favorites', 'Copy link', 'Move to Trash']);
  });

  it('Shift+F10 or the menu key on a focused row opens its More menu, a collection row too', async () => {
    const store = await renderSidebar();
    await act(() => store.getState().createObjectTitled('Harbor'));
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Harbor' }), { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menuitem', { name: 'Open in new tab' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'More for Harbor' })).toHaveFocus();
    await store.getState().createCollectionDef('Reading');
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Reading' }), { key: 'ContextMenu' });
    expect(screen.getByRole('menuitem', { name: 'Delete collection' })).toBeInTheDocument();
  });

  it('a right-click inside an open row menu does not move it', async () => {
    const store = await renderSidebar();
    await act(() => store.getState().createObjectTitled('Harbor'));
    fireEvent.click(await screen.findByRole('button', { name: 'More for Harbor' }));
    fireEvent.contextMenu(screen.getByRole('menuitem', { name: 'Copy link' }), { clientX: 5, clientY: 5 });
    expect(screen.getByRole('menu')).not.toHaveAttribute('data-anchor');
  });

  it('the row menu opens an object in a new tab and favorites it', async () => {
    const store = await renderSidebar();
    const id = await act(() => store.getState().createObjectTitled('Harbor'));
    fireEvent.click(await screen.findByRole('button', { name: 'More for Harbor' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new tab' }));
    expect(captured).toEqual({ kind: 'object', objectId: id });
    fireEvent.click(screen.getByRole('button', { name: 'More for Harbor' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to favorites' }));
    await waitFor(() => expect(store.getState().objects.find((o) => o.id === id)?.favoritePosition).not.toBeNull());
  });

  it('Cmd-click on an object row opens it in a new tab', async () => {
    const store = await renderSidebar();
    const id = await act(() => store.getState().createObjectTitled('Harbor'));
    fireEvent.click(await screen.findByRole('button', { name: 'Harbor' }), { metaKey: true });
    expect(captured).toEqual({ kind: 'object', objectId: id });
  });

  it('Move to Trash in the row menu moves it to the Trash, and a Trash row shows while it holds something', async () => {
    const store = await renderSidebar();
    const id = await act(() => store.getState().createObjectTitled('Harbor'));
    expect(screen.queryByRole('button', { name: /^trash/i })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'More for Harbor' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to Trash' }));
    await waitFor(() => expect(store.getState().trash.map((e) => e.id)).toEqual([id]));
    fireEvent.click(await screen.findByRole('button', { name: /^trash/i }));
    expect(captured).toEqual({ kind: 'trash' });
    await act(() => store.getState().deleteForGood());
    expect(screen.queryByRole('button', { name: /^trash/i })).toBeNull();
  });

  it('on a phone, closes over the page once a page is chosen, even the open one, and on a tap beside it or Escape', async () => {
    stubNarrow(true);
    await renderSidebar();
    const open = () => act(() => setSidebarHidden(false));
    const shut = () => screen.getByRole('navigation', { name: 'Objects', hidden: true }).hasAttribute('inert');
    expect(shut()).toBe(true);
    for (const row of ['Calendar', 'Calendar', 'Tasks']) {
      open();
      expect(shut()).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: row }));
      expect(shut()).toBe(true);
    }
    open();
    fireEvent.click(document.querySelector('.app-drawer-scrim')!);
    expect(shut()).toBe(true);
    open();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(shut()).toBe(true);
  });
});
