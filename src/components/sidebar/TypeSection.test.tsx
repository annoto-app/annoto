import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { SHOWN, TypeSection } from './TypeSection';

const BOOK: ObjectType = { id: 'book', name: 'Book', icon: 'book', color: 'amber', isBuiltin: false, properties: [], createdAt: '', updatedAt: '' } as ObjectType;
const books = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, typeId: 'book', title: `Book ${i}`, properties: {} }) as unknown as AnnotoObject);

async function setup(objects: AnnotoObject[], { at, type = BOOK, expanded = true }: { at?: ViewTarget; type?: ObjectType; expanded?: boolean } = {}) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  const onToggle = vi.fn();
  render(
    <NavProvider initial={at}><WorkspaceProvider store={store}>
      <TypeSection type={type} objects={objects} expanded={expanded} onToggle={onToggle} />
    </WorkspaceProvider></NavProvider>,
  );
  return { onToggle };
}
const rows = () => screen.getAllByRole('listitem').map((li) => within(li).getAllByRole('button')[0].textContent);

describe('TypeSection', () => {
  it('shows the newest few, and the rest in place when asked', async () => {
    await setup(books(30));
    expect(rows()).toHaveLength(SHOWN);
    expect(rows()[0]).toBe('Book 0');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 30' }));
    expect(rows()).toHaveLength(30);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(rows()).toHaveLength(SHOWN);
  });

  it('shows one more than the few rather than a row that says so', async () => {
    await setup(books(SHOWN + 1));
    expect(rows()).toHaveLength(SHOWN + 1);
    expect(screen.queryByText(/Show all/)).toBeNull();
  });

  it('keeps the object on screen in the list, however old', async () => {
    await setup(books(30), { at: { kind: 'object', objectId: 'b25' } });
    expect(rows().at(-1)).toBe('Book 25');
  });

  it('folds from its name, and with the arrows', async () => {
    const { onToggle } = await setup(books(2));
    const name = screen.getByRole('button', { name: /^Books/ });
    fireEvent.click(name);
    expect(onToggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(name, { key: 'ArrowRight' }); // already open
    expect(onToggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(name, { key: 'ArrowLeft' });
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('shows the icon on the type only, and gives its objects the color for the pointer and for the open one', async () => {
    await setup(books(2), { at: { kind: 'object', objectId: 'b1' } });
    const [type, closed, open] = screen.getAllByRole('button', { name: /^Book/ });
    const icon = (row: HTMLElement) => row.querySelector('.an-side__icon')?.innerHTML;
    expect(icon(type)).toBeTruthy();
    expect(icon(closed)).toBeUndefined();
    expect(closed.style.getPropertyValue('--_hover')).toContain('var(--type-amber-soft)');
    expect(open).toHaveAttribute('aria-current', 'true');
    expect(open.style.getPropertyValue('--_soft')).toBe('var(--type-amber-soft)');
  });

  it('starts an object where its type\'s name starts, on the line in the type\'s color', async () => {
    await setup(books(1));
    const [type, book] = screen.getAllByRole('button', { name: /^Book/ });
    const iconAndGap = 18 + 8;
    expect(parseInt(book.style.paddingLeft)).toBe(parseInt(type.style.paddingLeft) + iconAndGap);
    expect(book.closest('ul')).toHaveClass('type-rows');
    expect(book.style.getPropertyValue('--_tint')).toBe('var(--type-amber-solid)');
  });

  it('says when there are none', async () => {
    await setup([]);
    expect(screen.getByText('No books yet')).toBeInTheDocument();
  });

  it('tells two meetings of the same name apart by their day', async () => {
    const meeting = { ...BOOK, id: 'm', name: 'Meeting', properties: [{ id: 'on', name: 'Date', kind: 'date' }] } as ObjectType;
    const sync = (id: string, on: string) => ({ id, typeId: 'm', title: 'Design sync', properties: { on } }) as unknown as AnnotoObject;
    await setup([sync('1', '2020-01-14'), sync('2', '2020-01-07')], { type: meeting });
    expect(rows()).toEqual(['Design syncJan 14', 'Design syncJan 7']);
  });
});
