import { describe, it, expect } from 'vitest';
import { configure, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import { mockIPC } from '@tauri-apps/api/mocks';
import { ONBOARDED_KEY } from '../../lib/onboarding/onboarding';
import { SEEN_KEY } from '../../lib/updates/news';
import { WorkspaceShell } from '../../App';

/** Query only the TabStrip tablist, not in-view segmented Tabs (Content/Properties/Backlinks). */
function tabStrip() {
  return within(screen.getByRole('tablist', { name: /open tabs/i }));
}

async function renderShell() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const feed = createFeedStore(repos.feed, { captureBlock: store.getState().captureBlock, loadTasks: store.getState().loadTasks, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 15 }) });
  render(
    <WorkspaceProvider store={store}>
      <FeedProvider store={feed}>
        <NavProvider>
          <WorkspaceShell />
        </NavProvider>
      </FeedProvider>
    </WorkspaceProvider>,
  );
  return store;
}

// The whole app shell on real SQLite, opening notes in the editor: ~1 s a test alone, several times that on a busy
// computer. The waits and the tests get room for it; a hang still fails.
configure({ asyncUtilTimeout: 5_000 });

describe('tabs integration', { timeout: 15_000 }, () => {
  it('starts with one Home tab showing the Home view', async () => {
    await renderShell();
    expect(tabStrip().getAllByRole('tab')).toHaveLength(1);
    expect(tabStrip().getByRole('tab', { name: /Home/ })).toBeInTheDocument();
  });

  /** Seed an existing object so the search palette has something to find. */
  async function seedRoadmap(store: Awaited<ReturnType<typeof renderShell>>) {
    const id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().renameObject(id, 'Roadmap');
    return id;
  }

  it('the new-tab button opens search; selecting an existing object opens it in a new tab', async () => {
    const store = await renderShell();
    await seedRoadmap(store);
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    const dialog = await screen.findByRole('dialog', { name: /command palette/i });
    fireEvent.change(within(dialog).getByLabelText(/search/i), { target: { value: 'road' } });
    fireEvent.click(await within(dialog).findByText('Roadmap'));
    expect(await tabStrip().findByRole('tab', { name: /Roadmap/ })).toBeInTheDocument();
    expect(tabStrip().getAllByRole('tab')).toHaveLength(2);
  });

  it('the first start after an update shows What\'s new once, and no shortcut acts behind it', async () => {
    const app = globalThis as { isTauri?: boolean };
    app.isTauri = true;
    mockIPC(() => null, { shouldMockEvents: true });
    localStorage.setItem(ONBOARDED_KEY, '1');
    localStorage.setItem(SEEN_KEY, '0.0.1');
    try {
      await renderShell();
      const news = await screen.findByRole('dialog', { name: /What's new in Annoto/ });
      await waitFor(() => expect(news).toContainElement(document.activeElement as HTMLElement)); // it listens by now
      fireEvent.keyDown(news, { key: 'k', code: 'KeyK', ctrlKey: true });
      expect(screen.queryByRole('dialog', { name: /command palette/i })).toBeNull();

      fireEvent.keyDown(news, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /What's new/ })).toBeNull());
      fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
      expect(await screen.findByRole('dialog', { name: /command palette/i })).toBeInTheDocument();
      expect(localStorage.getItem(SEEN_KEY)).not.toBe('0.0.1');
    } finally {
      delete app.isTauri;
      localStorage.clear();
    }
  });

  it('Cmd+W closes the active tab', async () => {
    const store = await renderShell();
    await seedRoadmap(store);
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    const dialog = await screen.findByRole('dialog', { name: /command palette/i });
    fireEvent.change(within(dialog).getByLabelText(/search/i), { target: { value: 'road' } });
    fireEvent.click(await within(dialog).findByText('Roadmap'));
    await tabStrip().findByRole('tab', { name: /Roadmap/ });
    expect(tabStrip().getAllByRole('tab')).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'w', ctrlKey: true });
    expect(tabStrip().getAllByRole('tab')).toHaveLength(1);
  });

  it('Cmd+W does not close a tab while the search palette is open', async () => {
    const store = await renderShell();
    await seedRoadmap(store);
    // open Roadmap in a new tab via search
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    const dialog = await screen.findByRole('dialog', { name: /command palette/i });
    fireEvent.change(within(dialog).getByLabelText(/search/i), { target: { value: 'road' } });
    fireEvent.click(await within(dialog).findByText('Roadmap'));
    await tabStrip().findByRole('tab', { name: /Roadmap/ });
    expect(tabStrip().getAllByRole('tab')).toHaveLength(2);
    // re-open the palette, then Cmd+W must be ignored (guard — no tab closes behind the overlay)
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    await screen.findByRole('dialog', { name: /command palette/i });
    fireEvent.keyDown(window, { key: 'w', ctrlKey: true });
    expect(tabStrip().getAllByRole('tab')).toHaveLength(2);
  });

  it('the Types + with a single type creates a page and opens it, title ready to type', async () => {
    const store = await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'New object' }));
    await waitFor(() => expect(store.getState().objects).toHaveLength(1));
    const title = await screen.findByRole('heading', { name: 'Title' });
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it('Cmd+N with several types asks which one in the palette', async () => {
    const store = await renderShell();
    await store.getState().createType({ name: 'Task' });
    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: /command palette/i });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Ship it' } });
    fireEvent.click(within(dialog).getByRole('option', { name: 'Task' }));
    await waitFor(() => expect(store.getState().objects.map((o) => o.title)).toContain('Ship it'));
  });
  it('Back and Forward, from the buttons, the shortcut and the mouse, move the tab through its places', async () => {
    const store = await renderShell();
    await seedRoadmap(store);
    const back = () => screen.getByRole('button', { name: 'Back' });
    const forward = () => screen.getByRole('button', { name: 'Forward' });
    expect(back()).toBeDisabled();
    expect(forward()).toBeDisabled();

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Objects' })).getByRole('button', { name: /^Tasks/ }));
    expect(await tabStrip().findByRole('tab', { name: /Tasks/ })).toBeInTheDocument();
    fireEvent.click(back());
    expect(await tabStrip().findByRole('tab', { name: /Home/ })).toBeInTheDocument();
    expect(forward()).toBeEnabled();

    fireEvent.keyDown(window, { key: ']', code: 'BracketRight', ctrlKey: true });
    expect(await tabStrip().findByRole('tab', { name: /Tasks/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: '[', code: 'BracketLeft', ctrlKey: true });
    expect(await tabStrip().findByRole('tab', { name: /Home/ })).toBeInTheDocument();

    fireEvent.mouseUp(window, { button: 4 });
    expect(await tabStrip().findByRole('tab', { name: /Tasks/ })).toBeInTheDocument();
    fireEvent.mouseUp(window, { button: 3 });
    expect(await tabStrip().findByRole('tab', { name: /Home/ })).toBeInTheDocument();
    expect(tabStrip().getAllByRole('tab')).toHaveLength(1);
  });
});
