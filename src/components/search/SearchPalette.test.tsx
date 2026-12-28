import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useLayout, useNav } from '../../stores/NavContext';
import { todayIso } from '../../lib/date/day';
import { stubPhone } from '../../hooks/testPhone';
import { SearchPalette } from './SearchPalette';
import { closeVersionHistory, useVersionHistory } from '../history/historyStore';

function TabCount() {
  const { tabs } = useLayout();
  return <span data-testid="tabs">{tabs.length}</span>;
}

function Target() {
  const { currentTarget } = useNav();
  return <span data-testid="obj">{currentTarget.kind === 'object' ? currentTarget.objectId : currentTarget.kind}</span>;
}

function CurrentTarget() {
  const { currentTarget } = useNav();
  return (
    <span data-testid="target">
      {currentTarget.kind === 'day' ? `day:${currentTarget.date}` : currentTarget.kind}
    </span>
  );
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const objId = await s.getState().createObject(pageTypeId);
  await s.getState().renameObject(objId, 'Roadmap');
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return s;
}

describe('SearchPalette', () => {
  it('shows results and navigates on click', async () => {
    const s = await setup();
    const onClose = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'road' } });
    const hit = await screen.findByText('Roadmap');
    fireEvent.click(hit);
    expect(onClose).toHaveBeenCalled();
  });
  it('says that search is still catching up while a search finds nothing, then searches again', async () => {
    const s = await setup();
    let done = () => {};
    const running = s.getState().catchUpSearch(() => new Promise<void>((resolve) => { done = resolve; }));
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'zebra' } });
    expect(await screen.findByText('No objects match “zebra” yet: search is still catching up with your notes')).toBeInTheDocument();
    s.setState({ runSearch: async () => s.setState({ searchResults: [{ objectId: s.getState().objects[0].id, title: 'Zebra', snippet: '' }] }) });
    done();
    await running;
    expect(await screen.findByText('Roadmap')).toBeInTheDocument();
  });
  it('new-tab mode opens a chosen object in a new tab (does not reuse the active tab)', async () => {
    const s = await setup();
    render(<NavProvider><WorkspaceProvider store={s}><TabCount /><SearchPalette open mode="new-tab" onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    expect(screen.getByTestId('tabs').textContent).toBe('1');
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'road' } });
    fireEvent.click(await screen.findByText('Roadmap'));
    expect(screen.getByTestId('tabs').textContent).toBe('2');
  });
  it('Escape closes', async () => {
    const s = await setup();
    const onClose = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
    fireEvent.keyDown(screen.getByRole('dialog', { name: /command palette/i }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
  it('Capture to today action captures the text and redirects to today', async () => {
    const s = await setup();
    render(<NavProvider><WorkspaceProvider store={s}><CurrentTarget /><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'buy milk' } });
    fireEvent.click(await screen.findByRole('option', { name: /capture to today/i }));
    // Redirects to today's daily note once the capture resolves.
    await waitFor(() => expect(screen.getByTestId('target').textContent).toBe(`day:${todayIso()}`));
    // And the captured text is indexed for search.
    await s.getState().runSearch('milk');
    expect(s.getState().searchResults.length).toBeGreaterThan(0);
  });

  it('Capture to Inbox action fires when query present and adds unfiled object', async () => {
    const s = await setup();
    const onClose = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'read Dune' } });
    fireEvent.click(await screen.findByRole('option', { name: /capture to inbox/i }));
    await waitFor(() => {
      const titles = s.getState().inboxObjects.map((o) => o.title);
      expect(titles).toContain('read Dune');
    });
    expect(onClose).toHaveBeenCalled();
  });
  it('lists recent objects before anything is typed', async () => {
    const s = await setup();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    expect(screen.getByText('Recent')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /roadmap/i })).toBeInTheDocument();
  });

  it('arrow keys move the highlight and Enter opens it', async () => {
    const s = await setup();
    const onClose = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><Target /><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
    const input = screen.getByLabelText(/search/i);
    fireEvent.change(input, { target: { value: 'road' } });
    const hit = await screen.findByRole('option', { name: /roadmap/i });
    expect(hit).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(hit).toHaveAttribute('aria-selected', 'false');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    const id = s.getState().objects.find((o) => o.title === 'Roadmap')!.id;
    expect(screen.getByTestId('obj').textContent).toBe(id);
    expect(onClose).toHaveBeenCalled();
  });

  it('⌘Enter opens the highlighted object in a new tab', async () => {
    const s = await setup();
    render(<NavProvider><WorkspaceProvider store={s}><TabCount /><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    const input = screen.getByLabelText(/search/i);
    fireEvent.change(input, { target: { value: 'road' } });
    await screen.findByRole('option', { name: /roadmap/i });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(screen.getByTestId('tabs').textContent).toBe('2');
  });

  it('creates an object titled with the query when there is one type to choose', async () => {
    const s = await setup();
    render(<NavProvider><WorkspaceProvider store={s}><Target /><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'Launch plan' } });
    fireEvent.click(await screen.findByRole('option', { name: /create .launch plan./i }));
    await waitFor(() => expect(s.getState().objects.some((o) => o.title === 'Launch plan')).toBe(true));
    const id = s.getState().objects.find((o) => o.title === 'Launch plan')!.id;
    await waitFor(() => expect(screen.getByTestId('obj').textContent).toBe(id));
  });

  it('asks for the type when there are several, keeping the typed title', async () => {
    const s = await setup();
    const taskTypeId = await s.getState().createType({ name: 'Task' });
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    const input = screen.getByLabelText(/search/i);
    fireEvent.change(input, { target: { value: 'Fix the bug' } });
    fireEvent.click(await screen.findByRole('option', { name: /create .fix the bug./i }));
    expect(screen.getByText(/create .fix the bug. as/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Task' }));
    await waitFor(() => expect(s.getState().objects.find((o) => o.title === 'Fix the bug')?.typeId).toBe(taskTypeId));
  });

  it('Escape in the type step goes back to the search, not out of the palette', async () => {
    const s = await setup();
    await s.getState().createType({ name: 'Task' });
    const onClose = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open view="create" onClose={onClose} /></WorkspaceProvider></NavProvider>);
    expect(screen.getByRole('option', { name: 'Task' })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText('Title')); // caret in the title, not on the back button
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('option', { name: 'Task' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText(/search everything/i));
  });

  it('stars and unstars the open object from its actions', async () => {
    const s = await setup();
    const id = s.getState().objects.find((o) => o.title === 'Roadmap')!.id;
    const onClose = vi.fn();
    const palette = (
      <NavProvider initial={{ kind: 'object', objectId: id }}>
        <WorkspaceProvider store={s}><SearchPalette open onClose={onClose} /></WorkspaceProvider>
      </NavProvider>
    );
    const { unmount } = render(palette);
    fireEvent.click(screen.getByRole('option', { name: /Add “Roadmap” to favorites/ }));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(s.getState().objects.find((o) => o.id === id)?.favoritePosition).toBe(1));
    unmount();
    render(palette);
    fireEvent.click(screen.getByRole('option', { name: /Remove “Roadmap” from favorites/ }));
    await waitFor(() => expect(s.getState().objects.find((o) => o.id === id)?.favoritePosition).toBeNull());
  });

  it('offers no favorite action when no object is open, or once a search is typed', async () => {
    const s = await setup();
    const id = s.getState().objects.find((o) => o.title === 'Roadmap')!.id;
    const { unmount } = render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    expect(screen.queryByRole('option', { name: /favorites/ })).toBeNull();
    unmount();
    render(<NavProvider initial={{ kind: 'object', objectId: id }}><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'road' } });
    expect(screen.queryByRole('option', { name: /favorites/ })).toBeNull();
  });

  it('typing "fav" or "star" brings the favorite action up', async () => {
    const s = await setup();
    const id = s.getState().objects.find((o) => o.title === 'Roadmap')!.id;
    render(<NavProvider initial={{ kind: 'object', objectId: id }}><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    for (const q of ['fav', 'Star']) {
      fireEvent.change(screen.getByLabelText(/search/i), { target: { value: q } });
      expect(screen.getByRole('option', { name: /Add “Roadmap” to favorites/ })).toBeInTheDocument();
    }
  });

  it('opens the version history of the note on screen, also when "history" is typed', async () => {
    const s = await setup();
    const id = s.getState().objects.find((o) => o.title === 'Roadmap')!.id;
    const onClose = vi.fn();
    render(<NavProvider initial={{ kind: 'object', objectId: id }}><WorkspaceProvider store={s}><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'history' } });
    fireEvent.click(screen.getByRole('option', { name: /Version history of “Roadmap”/ }));
    expect(onClose).toHaveBeenCalled();
    expect(useVersionHistory.getState().objectId).toBe(id);
    closeVersionHistory();
  });

  it('offers Keyboard shortcuts among the actions, opening the sheet', async () => {
    const s = await setup();
    const onClose = vi.fn();
    const onShowShortcuts = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={onClose} onShowShortcuts={onShowShortcuts} /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('option', { name: /Keyboard shortcuts/ }));
    expect(onClose).toHaveBeenCalled();
    expect(onShowShortcuts).toHaveBeenCalledTimes(1);
  });

  it('typing "shortcuts", "keyboard" or "keys" brings Keyboard shortcuts up first, and Enter opens the sheet', async () => {
    const s = await setup();
    const onShowShortcuts = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} onShowShortcuts={onShowShortcuts} /></WorkspaceProvider></NavProvider>);
    const field = screen.getByLabelText(/search/i);
    for (const q of ['shortcuts', 'Keyb', 'keys']) {
      fireEvent.change(field, { target: { value: q } });
      expect(screen.getByRole('option', { name: /Keyboard shortcuts/ })).toHaveAttribute('aria-selected', 'true');
    }
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onShowShortcuts).toHaveBeenCalledTimes(1);
  });

  it('leaves Keyboard shortcuts out for an unrelated search, or when no sheet is wired', async () => {
    const s = await setup();
    const { unmount } = render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} onShowShortcuts={() => {}} /></WorkspaceProvider></NavProvider>);
    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'road' } });
    expect(screen.queryByRole('option', { name: /Keyboard shortcuts/ })).toBeNull();
    unmount();
    render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
    expect(screen.queryByRole('option', { name: /Keyboard shortcuts/ })).toBeNull();
  });

  it('typing "weekly" or "review" offers the Weekly review of this week, and Enter opens it', async () => {
    const s = await setup();
    const onClose = vi.fn();
    render(<NavProvider><WorkspaceProvider store={s}><Target /><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>);
    const field = screen.getByLabelText(/search/i);
    fireEvent.change(field, { target: { value: 'road' } });
    expect(screen.queryByRole('option', { name: /Weekly review/ })).toBeNull();
    fireEvent.change(field, { target: { value: 'weekly rev' } });
    const option = screen.getByRole('option', { name: /Weekly review/ });
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(option.textContent).toMatch(/Week \d+/);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByTestId('obj').textContent).toBe('week');
    expect(onClose).toHaveBeenCalled();
  });

  it('on a phone it fills the screen: a button leaves it, and nothing speaks of a sidebar', async () => {
    const s = await setup();
    const onClose = vi.fn();
    const palette = <NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={onClose} /></WorkspaceProvider></NavProvider>;
    const { unmount } = render(palette);
    expect(screen.getByRole('option', { name: /sidebar/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    unmount();
    stubPhone(true);
    render(palette);
    expect(screen.queryByRole('option', { name: /sidebar/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });
});
