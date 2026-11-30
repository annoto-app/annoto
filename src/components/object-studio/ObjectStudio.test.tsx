import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { TypesStudio } from './ObjectStudio';

async function renderStudio() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  render(
    <WorkspaceProvider store={store}>
      <TypesStudio />
    </WorkspaceProvider>,
  );
  return store;
}

describe('ObjectStudio', () => {
  it('lists every type as a settings row, and a row opens that type to edit', async () => {
    await renderStudio();
    const list = screen.getByRole('list', { name: 'Types' });
    expect(list).toHaveTextContent('Page');
    expect(list).toHaveTextContent('Built-in');
    fireEvent.click(screen.getByRole('button', { name: 'Daily Note' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Daily Note' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All types' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Types' })).toBeInTheDocument();
  });

  it('a new type keeps its page open once saved, and Delete goes back to the list', async () => {
    const store = await renderStudio();
    fireEvent.click(screen.getByRole('button', { name: /new type/i }));
    fireEvent.change(screen.getByLabelText(/type name/i), { target: { value: 'Recipe' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Recipe' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Delete type' }));
    await waitFor(() => expect(store.getState().objectTypes.some((t) => t.name === 'Recipe')).toBe(false));
    expect(screen.getByRole('heading', { level: 2, name: 'Types' })).toBeInTheDocument();
  });

  it('creates a new type and shows it in the list', async () => {
    const store = await renderStudio();
    fireEvent.click(screen.getByRole('button', { name: /new type/i }));
    fireEvent.change(screen.getByLabelText(/type name/i), { target: { value: 'Book' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(store.getState().objectTypes.some((t) => t.name === 'Book')).toBe(true));
  });
});
