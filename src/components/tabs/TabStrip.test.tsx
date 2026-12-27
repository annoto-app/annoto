import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useLayout } from '../../stores/NavContext';
import { TabStrip } from './TabStrip';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const id = await store.getState().createObject(pageTypeId);
  await store.getState().renameObject(id, 'Roadmap');
  await store.getState().loadObjects();
  return { store, objectId: id };
}

function Seed({ objectId }: { objectId: string }) {
  const { openInNewTab } = useLayout();
  return <button onClick={() => openInNewTab({ kind: 'object', objectId })}>seed</button>;
}

function harness(store: ReturnType<typeof createWorkspaceStore>, objectId: string, onNewTab = () => {}) {
  return render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        <Seed objectId={objectId} />
        <TabStrip onNewTab={onNewTab} />
      </WorkspaceProvider>
    </NavProvider>,
  );
}

describe('TabStrip', () => {
  it('renders a tab per open tab with resolved labels', async () => {
    const { store, objectId } = await setup();
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed'));
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: /Home/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Roadmap/ })).toBeInTheDocument();
  });

  it('marks the active tab with aria-selected', async () => {
    const { store, objectId } = await setup();
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed')); // object becomes active
    expect(screen.getByRole('tab', { name: /Roadmap/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Home/ })).toHaveAttribute('aria-selected', 'false');
  });

  it('tints a tab with the color of its object type, and leaves the others neutral', async () => {
    const { store, objectId } = await setup();
    const { typeId } = store.getState().objects.find((o) => o.id === objectId)!;
    const { color } = store.getState().objectTypes.find((t) => t.id === typeId)!;
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed'));
    expect(screen.getByRole('tab', { name: /Roadmap/ }).style.getPropertyValue('--_soft')).toBe(`var(--type-${color}-soft)`);
    expect(screen.getByRole('tab', { name: /Home/ }).style.getPropertyValue('--_soft')).toBe('');
  });

  it('clicking a tab selects it', async () => {
    const { store, objectId } = await setup();
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed'));
    fireEvent.click(screen.getByRole('tab', { name: /Home/ }));
    expect(screen.getByRole('tab', { name: /Home/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('the close button removes a tab', async () => {
    const { store, objectId } = await setup();
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed'));
    // there are 2 "Close tab" buttons (one per tab) — close the Roadmap tab specifically
    const roadmap = screen.getByRole('tab', { name: /Roadmap/ });
    fireEvent.click(within(roadmap).getByRole('button', { name: 'Close tab' }));
    await screen.findByRole('tab', { name: /Home/ });
    expect(screen.queryByRole('tab', { name: /Roadmap/ })).toBeNull();
  });

  it('the new-tab button calls onNewTab', async () => {
    const { store, objectId } = await setup();
    const onNewTab = vi.fn();
    harness(store, objectId, onNewTab);
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    expect(onNewTab).toHaveBeenCalled();
  });

  it('selects a tab via keyboard (Enter)', async () => {
    const { store, objectId } = await setup();
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed')); // object active
    const home = screen.getByRole('tab', { name: /Home/ });
    home.focus();
    fireEvent.keyDown(home, { key: 'Enter' });
    expect(screen.getByRole('tab', { name: /Home/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('only the active tab is in the tab order (roving tabindex)', async () => {
    const { store, objectId } = await setup();
    harness(store, objectId);
    fireEvent.click(screen.getByText('seed')); // Roadmap active
    expect(screen.getByRole('tab', { name: /Roadmap/ })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: /Home/ })).toHaveAttribute('tabindex', '-1');
  });
});
