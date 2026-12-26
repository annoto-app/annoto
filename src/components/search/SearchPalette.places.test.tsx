import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { targetKey, type ViewTarget } from '../../lib/nav/target';
import { SearchPalette } from './SearchPalette';

function Where() {
  const { currentTarget } = useNav();
  return <output data-testid="where">{currentTarget.kind === 'settings' ? `settings:${currentTarget.section}` : targetKey(currentTarget)}</output>;
}

async function setup(initial?: ViewTarget | ((ids: { kitchen: string; sam: string }) => ViewTarget)) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  const st = store.getState;
  await st().loadObjectTypes();
  await st().createType({ name: 'Book', icon: 'book', color: 'amber' });
  const kitchen = await st().createObject(page, 'Kitchen renovation');
  const sam = await st().createObject(page, 'Sam Lee');
  await st().saveDoc(sam, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Works on the kitchen and the kitchen plan' }] }] });
  await st().addTag(kitchen, 'home-works');
  await st().loadObjects();
  await st().loadTags();
  const onClose = vi.fn();
  const at = typeof initial === 'function' ? initial({ kitchen, sam }) : initial;
  render(<NavProvider initial={at}><WorkspaceProvider store={store}><Where /><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
  const field = screen.getByLabelText('Search everything');
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const enter = () => fireEvent.keyDown(field, { key: 'Enter' });
  return { store, type, enter, onClose, kitchen, sam };
}
const where = () => screen.getByTestId('where').textContent;

describe('SearchPalette: going places', () => {
  it('opens a page, a day and a Settings section from the keyboard', async () => {
    const p = await setup();
    p.type('calen');
    p.enter();
    expect(where()).toBe('calendar');
    p.type('2027-01-05');
    p.enter();
    expect(where()).toBe('day:2027-01-05');
    p.type('microphone');
    fireEvent.click(screen.getByRole('option', { name: /Settings › Meeting recording/ }));
    expect(where()).toBe('settings:recording');
  });

  it('opens a tag', async () => {
    const p = await setup();
    p.type('#works');
    p.enter();
    expect(where()).toMatch(/^tag:/);
  });

  it('switches the theme', async () => {
    const p = await setup();
    const before = document.documentElement.dataset.theme;
    p.type('dark');
    fireEvent.click(screen.getByRole('option', { name: /Switch to (dark|light) theme/ }));
    expect(document.documentElement.dataset.theme).not.toBe(before);
    expect(p.onClose).toHaveBeenCalled();
  });

  it('lists the note named by the words first, and shows where the others say them', async () => {
    const p = await setup();
    p.type('kit');
    const objects = await screen.findByRole('group', { name: 'Objects' });
    await waitFor(() => expect(within(objects).getAllByRole('option')).toHaveLength(2));
    const [named, mention] = within(objects).getAllByRole('option');
    expect(named).toHaveTextContent('Kitchen renovation');
    expect(named.querySelector('mark')).toBeNull(); // its title says why
    expect(mention).toHaveTextContent('Sam Lee');
    expect([...mention.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['kit', 'kit']);
  });

  it('"new book Dune" makes a Book titled Dune', async () => {
    const p = await setup();
    p.type('new book Dune');
    fireEvent.click(await screen.findByRole('option', { name: /New Book “Dune”/ }));
    await waitFor(() => expect(where()).toMatch(/^object:/));
    const book = p.store.getState().objectTypes.find((t) => t.name === 'Book')!;
    expect(p.store.getState().objects.filter((o) => o.typeId === book.id).map((o) => o.title)).toEqual(['Dune']);
  });

  it('Recent leaves out the note on screen: ↵ goes to the one before it', async () => {
    const p = await setup(({ sam }) => ({ kind: 'object', objectId: sam }));
    const recent = screen.getByRole('group', { name: 'Recent' });
    expect(within(recent).getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringContaining('Kitchen renovation')]);
    p.enter();
    expect(where()).toBe(`object:${p.kitchen}`);
  });
});
