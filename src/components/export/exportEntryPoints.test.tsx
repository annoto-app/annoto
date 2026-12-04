import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({ ...(await importOriginal<object>()), invoke }));

import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { ObjectView } from '../object-view/ObjectView';
import { SearchPalette } from '../search/SearchPalette';

async function workspace() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const objectId = await store.getState().createObjectTitled('Roadmap');
  await store.getState().ensureDaily('2026-12-04');
  await store.getState().saveDaily('2026-12-04', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Day' }] }] });
  await store.getState().loadObjects();
  return { store, objectId };
}

const palette = async (initial: ViewTarget) => {
  const { store, objectId } = await workspace();
  render(<NavProvider initial={initial}><WorkspaceProvider store={store}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
  return { store, objectId };
};

describe('Export as Markdown entry points', () => {
  beforeEach(() => { invoke.mockReset(); invoke.mockResolvedValue(null); });

  it('is in the object’s More menu and opens the save dialog with the title as name', async () => {
    const { store, objectId } = await workspace();
    render(<NavProvider initial={{ kind: 'object', objectId }}><WorkspaceProvider store={store}><ObjectView target={{ kind: 'object', objectId }} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export as Markdown…' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('export_choose_file', { name: 'Roadmap.md' }));
  });

  it('is not offered in ⌘K when no object is on screen', async () => {
    await palette({ kind: 'home' });
    expect(screen.queryByText(/as Markdown/)).toBeNull();
  });

  it('exports the open object from ⌘K, found by typing "export md"', async () => {
    const { store } = await workspace();
    const objectId = store.getState().objects.find((o) => o.title === 'Roadmap')!.id;
    render(<NavProvider initial={{ kind: 'object', objectId }}><WorkspaceProvider store={store}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'export md' } });
    fireEvent.click(await screen.findByText('Export “Roadmap” as Markdown…'));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('export_choose_file', { name: 'Roadmap.md' }));
  });

  it('exports the day’s note from ⌘K on a day', async () => {
    await palette({ kind: 'day', date: '2026-12-04' });
    fireEvent.click(await screen.findByText(/as Markdown…/));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('export_choose_file', { name: '2026-12-04.md' }));
  });

  it('does not offer export when the search is about something else', async () => {
    const { store, objectId } = await workspace();
    render(<NavProvider initial={{ kind: 'object', objectId }}><WorkspaceProvider store={store}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'road' } });
    await screen.findByText('Roadmap');
    expect(screen.queryByText(/as Markdown/)).toBeNull();
  });
});
