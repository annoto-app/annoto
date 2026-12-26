import { describe, it, expect } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useEditor, EditorContent, type NodeViewProps } from '@tiptap/react';
import { richDocExtensions } from '../../lib/editor/extensions';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { WikiLinkChip } from './WikiLinkChip';

// The NodeView only reads node.attrs; the rest of NodeViewProps is irrelevant
// to this unit, so we feed a minimal stub typed as NodeViewProps.
function chipProps(targetId: string, label: string, alias: string | null = null): NodeViewProps {
  return { node: { attrs: { targetId, label, alias } } } as unknown as NodeViewProps;
}

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const target = await repos.objects.create({ typeId: pageTypeId, title: 'My Target' });
  await store.getState().loadObjects();
  return { store, target };
}

function renderChip(store: ReturnType<typeof createWorkspaceStore>, node: ReactNode) {
  return render(
    <NavProvider>
      <NavProbe />
      <WorkspaceProvider store={store}>{node}</WorkspaceProvider>
    </NavProvider>,
  );
}

describe('WikiLinkChip', () => {
  it('renders the target title as a button and navigates on click', async () => {
    captured = null;
    const { store, target } = await setup();
    renderChip(store, <WikiLinkChip {...chipProps(target.id, 'My Target')} />);
    const chip = await screen.findByRole('button', { name: /My Target/ });
    fireEvent.click(chip);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: target.id }));
  });

  it('shows the new title as soon as the target is renamed', async () => {
    const { store, target } = await setup();
    renderChip(store, <WikiLinkChip {...chipProps(target.id, 'My Target')} />);
    await screen.findByRole('button', { name: /My Target/ });
    await act(() => store.getState().renameObject(target.id, 'Renamed 🚀 target'));
    expect(await screen.findByRole('button', { name: /Renamed 🚀 target/ })).toBeInTheDocument();
  });

  it('keeps a custom alias after a rename, and names the target to screen readers and in its card', async () => {
    const { store, target } = await setup();
    renderChip(store, <WikiLinkChip {...chipProps(target.id, 'My Target', 'that thing')} />);
    await act(() => store.getState().renameObject(target.id, 'Renamed'));
    const chip = await screen.findByRole('button', { name: /that thing/ });
    expect(chip).toHaveAttribute('aria-description', 'Renamed');
    expect(chip).toHaveAttribute('data-peek'); // hovering it shows the target's card
    expect(chip).toHaveAccessibleDescription('Renamed');
  });

  it('reads "Deleted" for a target gone for good, with no Restore', async () => {
    const { store } = await setup();
    renderChip(store, <WikiLinkChip {...chipProps('gone', 'Ghost')} />);
    expect(await screen.findByRole('button', { name: 'Deleted' })).toBeDisabled();
    expect(screen.queryByText('In Trash')).toBeNull();
    expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
  });

  it('keeps the title of a target in the Trash, marked "In Trash", and Restore brings it back', async () => {
    captured = null;
    const { store, target } = await setup();
    await store.getState().deleteObject(target.id);
    renderChip(store, <WikiLinkChip {...chipProps(target.id, 'My Target')} />);
    expect(await screen.findByRole('button', { name: 'My Target' })).toBeDisabled();
    expect(screen.getByText('In Trash')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Restore My Target' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'My Target' })).toBeEnabled());
    expect(screen.queryByText('In Trash')).toBeNull();
    expect(store.getState().objects.some((o) => o.id === target.id)).toBe(true);
  });

  it('renders the chip as a NodeView inside a real editor document', async () => {
    const { store, target } = await setup();
    function Harness() {
      const editor = useEditor({
        extensions: richDocExtensions('p'),
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'see ' },
                { type: 'wikilink', attrs: { targetId: target.id, label: 'My Target' } },
              ],
            },
          ],
        },
      });
      return <EditorContent editor={editor} />;
    }
    renderChip(store, <Harness />);
    expect(await screen.findByRole('button', { name: /My Target/ })).toBeInTheDocument();
  });
});
