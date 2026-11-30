import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { todayIso } from '../../lib/date/day';
import { CalendarView } from './CalendarView';

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const bookType = await store.getState().createType({ name: 'Book' });
  await store.getState().updateType(bookType, { properties: [{ id: 'due', name: 'Due', kind: 'date' }] });
  await store.getState().loadObjectTypes();
  const bookId = await store.getState().createObject(bookType);
  await store.getState().renameObject(bookId, 'Dune');
  await store.getState().setPropertyValue(bookId, 'due', todayIso()); // dated to today → in the current grid
  await store.getState().loadObjects();
  return { store, bookId };
}

describe('CalendarView', () => {
  it('shows a dated object on its day and opens it on click', async () => {
    captured = null;
    const { store, bookId } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    const item = await screen.findByRole('button', { name: 'Dune' });
    fireEvent.click(item);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: bookId }));
  });

  it("names a day's own daily note 'Daily note', not by its date again", async () => {
    const { store } = await setup();
    await store.getState().saveDaily(todayIso(), { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] });
    await store.getState().loadObjects();
    render(<NavProvider><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByRole('button', { name: 'Daily note' })).toBeInTheDocument();
  });

  it('clicking a day opens the Day view for that day', async () => {
    captured = null;
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByLabelText(`Open ${todayIso()}`));
    await waitFor(() => {
      expect(captured?.kind).toBe('day');
      if (captured?.kind === 'day') expect(captured.date).toBe(todayIso());
    });
  });

  it('navigates to the next month', async () => {
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    const before = document.querySelector('.app-crumb-cur')?.textContent;
    fireEvent.click(screen.getByLabelText('Next month'));
    expect(document.querySelector('.app-crumb-cur')?.textContent).not.toBe(before);
  });
});
