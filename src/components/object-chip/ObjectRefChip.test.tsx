import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useLayout } from '../../stores/NavContext';
import { ObjectRefList } from './ObjectRefList';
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
  return render(<NavProvider><WorkspaceProvider store={store}>{el}</WorkspaceProvider></NavProvider>);
}

/** The open tabs' titles count, read from the layout store. */
let tabCount = 0;
function TabProbe() {
  tabCount = useLayout().tabs.length;
  return null;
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

  it('a row names the type when it says something, and right-click opens the object menu', async () => {
    const { store, obj } = await setup();
    renderChip(store, <><TabProbe /><ObjectRefChip objectId={obj.id} variant="row" menu onSelect={() => {}} /></>);
    const main = screen.getByRole('button', { name: /^Dune/ });
    expect(main).toHaveTextContent('Novel');
    fireEvent.contextMenu(main);
    expect(screen.getByRole('menuitem', { name: 'Add to favorites' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Move to Trash' })).toBeInTheDocument();
    const before = tabCount;
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new tab' }));
    expect(tabCount).toBe(before + 1);
  });

  it('Shift+right-click leaves the system menu alone', async () => {
    const { store, obj } = await setup();
    renderChip(store, <ObjectRefChip objectId={obj.id} variant="row" menu onSelect={() => {}} />);
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Dune/ }), { shiftKey: true });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a row for a dangling id is inert and has no menu', async () => {
    const { store } = await setup();
    renderChip(store, <ObjectRefChip objectId="nope" variant="row" menu onSelect={() => {}} />);
    expect(screen.getByRole('button', { name: 'Missing' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull();
  });

  it('arrow keys, Home and End move between the rows of a list', async () => {
    const { store, obj } = await setup();
    const other = await store.getState().createObject(store.getState().pageTypeId, 'Arrakis');
    const third = await store.getState().createObject(store.getState().pageTypeId, 'Caladan');
    renderChip(store, (
      <ObjectRefList>
        {[obj.id, other, third].map((id) => <li key={id}><ObjectRefChip objectId={id} variant="row" menu onSelect={() => {}} /></li>)}
      </ObjectRefList>
    ));
    const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
    row('Dune').focus();
    fireEvent.keyDown(row('Dune'), { key: 'ArrowDown' });
    expect(row('Arrakis')).toHaveFocus();
    fireEvent.keyDown(row('Arrakis'), { key: 'End' });
    expect(row('Caladan')).toHaveFocus();
    fireEvent.keyDown(row('Caladan'), { key: 'ArrowDown' }); // stays on the last row
    expect(row('Caladan')).toHaveFocus();
    fireEvent.keyDown(row('Caladan'), { key: 'Home' });
    expect(row('Dune')).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'More for Dune' }), { key: 'ArrowDown' }); // the menu button keeps its own keys
    expect(row('Arrakis')).not.toHaveFocus();
  });
});
