import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { ObjectRefChip } from './ObjectRefChip';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const novel = await repos.objectTypes.create({ name: 'Novel', icon: 'book', color: 'amber', properties: [] });
  const obj = await repos.objects.create({ typeId: novel.id, title: 'Dune' });
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  return { store, obj };
}

function renderChip(store: Awaited<ReturnType<typeof setup>>['store'], el: React.ReactElement) {
  return render(<WorkspaceProvider store={store}>{el}</WorkspaceProvider>);
}

describe('ObjectRefChip', () => {
  it('resolves title + type color and fires onSelect', async () => {
    const { store, obj } = await setup();
    const onSelect = vi.fn();
    renderChip(store, <ObjectRefChip objectId={obj.id} onSelect={onSelect} />);
    const chip = screen.getByText('Dune');
    expect(chip.getAttribute('style') ?? '').toContain('--type-amber-solid');
    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledWith(obj.id);
  });

  it('renders a Missing chip for a dangling id', async () => {
    const { store } = await setup();
    renderChip(store, <ObjectRefChip objectId="nope" onSelect={() => {}} />);
    expect(screen.getByText('Missing')).toBeInTheDocument();
  });
});
