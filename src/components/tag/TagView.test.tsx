import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { TagView } from './TagView';
import { TagUndoToast } from './TagUndoToast';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const objId = await store.getState().createObject(pageTypeId);
  await store.getState().renameObject(objId, 'Tagged');
  await store.getState().addTag(objId, 'shared');
  const tagId = (await store.getState().getObjectTags(objId))[0].id;
  return { store, objId, tagId };
}

async function setupTwo() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  // create two pages with different tags so both tags exist
  await store.getState().createPage();
  const obj1Id = store.getState().objects[store.getState().objects.length - 1].id;
  await store.getState().addTag(obj1Id, 'source');
  const srcId = (await store.getState().getObjectTags(obj1Id))[0].id;
  await store.getState().createPage();
  const obj2Id = store.getState().objects[store.getState().objects.length - 1].id;
  await store.getState().addTag(obj2Id, 'destination');
  const dstId = (await store.getState().getObjectTags(obj2Id)).find((t) => t.name === 'destination')!.id;
  return { store, srcId, dstId };
}

describe('TagView', () => {
  it('shows the tag name and its objects, opening one on click', async () => {
    captured = null;
    const { store, objId, tagId } = await setup();
    render(<NavProvider initial={{ kind: 'tag', tagId }}><NavProbe /><WorkspaceProvider store={store}><TagView target={{ kind: 'tag', tagId }} /></WorkspaceProvider></NavProvider>);
    expect(screen.getByRole('heading', { name: '#shared' })).toBeInTheDocument();
    const btn = await screen.findByRole('button', { name: 'Tagged' });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(captured?.kind).toBe('object');
      if (captured?.kind === 'object') expect(captured.objectId).toBe(objId);
    });
  });

  it('renames the tag from the topbar input', async () => {
    const { store, tagId } = await setup();
    render(<NavProvider initial={{ kind: 'tag', tagId }}><WorkspaceProvider store={store}><TagView target={{ kind: 'tag', tagId }} /></WorkspaceProvider></NavProvider>);
    expect(screen.queryByLabelText('Tag name')).toBeNull(); // no form in the top bar until asked
    fireEvent.click(screen.getByRole('button', { name: 'Edit tag' }));
    const input = screen.getByLabelText('Tag name');
    fireEvent.change(input, { target: { value: 'Books' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(store.getState().tags.find((t) => t.id === tagId)?.name).toBe('Books');
    });
  });

  it('sets tag color from the swatch picker', async () => {
    const { store, tagId } = await setup();
    render(<NavProvider initial={{ kind: 'tag', tagId }}><WorkspaceProvider store={store}><TagView target={{ kind: 'tag', tagId }} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Edit tag' }));
    const group = screen.getByRole('group', { name: /color/i });
    fireEvent.click(within(group).getByRole('button', { name: 'teal' }));
    await waitFor(() => {
      expect(store.getState().tags.find((t) => t.id === tagId)?.color).toBe('teal');
    });
    // crumb picks up the tint via the .app-crumb-tag --_s/--_b contract
    const view = screen.getByRole('main', { name: 'Tag' });
    const crumb = view.querySelector('.app-crumb-tag') as HTMLElement;
    expect(crumb.style.getPropertyValue('--_s')).toContain('teal');
  });

  it('deletes the tag via the More menu and leaves the tag view', async () => {
    captured = null;
    const { store, tagId } = await setup();
    render(<NavProvider initial={{ kind: 'tag', tagId }}><NavProbe /><WorkspaceProvider store={store}><TagView target={{ kind: 'tag', tagId }} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
    await waitFor(() => {
      expect(store.getState().tags).toHaveLength(0);
      expect(captured?.kind).toBe('home');
    });
  });

  it('Undo after a delete opens the tag again, on the objects that had it', async () => {
    useToasts.setState({ toasts: [] });
    captured = null;
    const { store, objId, tagId } = await setup();
    render(<NavProvider initial={{ kind: 'tag', tagId }}><NavProbe /><WorkspaceProvider store={store}><TagView target={{ kind: 'tag', tagId }} /><TagUndoToast /><Toaster /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
    const toast = (await screen.findByText('Deleted #shared from 1 object')).closest('.an-toast') as HTMLElement;
    // Its page, still open in another tab, says so rather than stay blank.
    expect(screen.getByText('Tag not found')).toBeInTheDocument();

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(captured).toEqual({ kind: 'tag', tagId: store.getState().tags[0]?.id }));
    expect((await store.getState().getObjectTags(objId)).map((t) => t.name)).toEqual(['shared']);
  });

  it('merges into another tag via the More menu', async () => {
    const { store, srcId, dstId } = await setupTwo();
    render(<NavProvider initial={{ kind: 'tag', tagId: srcId }}><WorkspaceProvider store={store}><TagView target={{ kind: 'tag', tagId: srcId }} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /merge into/i }));
    const select = screen.getByLabelText('Merge into');
    fireEvent.change(select, { target: { value: dstId } });
    fireEvent.click(screen.getByRole('button', { name: /^merge$/i }));
    await waitFor(() => {
      expect(store.getState().tags).toHaveLength(1);
    });
  });

  describe('rename onto an existing tag', () => {
    beforeEach(() => useToasts.setState({ toasts: [] }));
    /** TagView for whatever tag is open, as MainPane does. */
    function Routed() {
      const { currentTarget } = useNav();
      return currentTarget.kind === 'tag' ? <TagView target={currentTarget} /> : null;
    }
    async function renameTo(name: string) {
      const ctx = await setupTwo();
      render(<NavProvider initial={{ kind: 'tag', tagId: ctx.srcId }}><NavProbe /><WorkspaceProvider store={ctx.store}><Routed /><TagUndoToast /><Toaster /></WorkspaceProvider></NavProvider>);
      fireEvent.click(screen.getByRole('button', { name: 'Edit tag' }));
      const input = screen.getByLabelText('Tag name');
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: 'Enter' });
      return ctx;
    }

    it('asks first, then merges, opens the tag merged into, and offers Undo', async () => {
      const { store, srcId, dstId } = await renameTo(' DESTINATION ');
      const ask = await screen.findByRole('group', { name: /merge tags/i });
      expect(ask).toHaveTextContent('#destination already exists. Merge #source into it? Its 1 object moves there.');
      expect(store.getState().tags).toHaveLength(2); // nothing changes before the answer

      fireEvent.click(within(ask).getByRole('button', { name: 'Merge' }));

      await waitFor(() => expect(store.getState().tags.map((t) => t.id)).toEqual([dstId]));
      await waitFor(() => expect(captured).toEqual({ kind: 'tag', tagId: dstId }));
      const toast = (await screen.findByText('Merged #source into #destination')).closest('.an-toast') as HTMLElement;

      fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));

      await waitFor(() => expect(store.getState().tags.map((t) => t.name).sort()).toEqual(['destination', 'source']));
      const restored = store.getState().tags.find((t) => t.name === 'source')!;
      expect(restored.id).not.toBe(srcId);
      await waitFor(() => expect(captured).toEqual({ kind: 'tag', tagId: restored.id }));
    });

    it('keeps both tags on Cancel', async () => {
      const { store } = await renameTo('destination');
      const ask = await screen.findByRole('group', { name: /merge tags/i });
      fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('group', { name: /merge tags/i })).toBeNull();
      expect(store.getState().tags.map((t) => t.name).sort()).toEqual(['destination', 'source']);
    });

    it('closes the question on Escape', async () => {
      await renameTo('destination');
      const ask = await screen.findByRole('group', { name: /merge tags/i });
      fireEvent.keyDown(within(ask).getByRole('button', { name: 'Merge' }), { key: 'Escape' });
      expect(screen.queryByRole('group', { name: /merge tags/i })).toBeNull();
    });

    it('drops a typed # from the new name', async () => {
      const { store, srcId } = await renameTo('#origin');
      await waitFor(() => expect(store.getState().tags.find((t) => t.id === srcId)?.name).toBe('origin'));
    });

    it('offers Undo after a plain rename', async () => {
      const { store, srcId } = await renameTo('Origin');
      const toast = (await screen.findByText('Renamed to #Origin')).closest('.an-toast') as HTMLElement;
      fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(store.getState().tags.find((t) => t.id === srcId)?.name).toBe('source'));
      await waitFor(() => expect(screen.queryByText('Renamed to #Origin')).toBeNull());
    });
  });
});
