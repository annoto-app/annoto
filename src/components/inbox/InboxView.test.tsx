import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { InboxView } from './InboxView';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';
import { isMac } from '../../lib/keymap/keymap';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const types = await repos.objectTypes.findAll();
  const pageTypeId = types.find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  await s.getState().loadInbox();
  return s;
}

describe('InboxView', () => {
  // Strategy: real timers + waitFor for async store actions.
  // vi.useFakeTimers() deadlocks with promise-based store actions (SQLite async).
  // The 5s toast is short enough that waitFor covers it.

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useToasts.setState({ toasts: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the captures without an engine-speak query line', async () => {
    const s = await setup();
    await act(async () => {
      await s.getState().captureToInbox('Test capture');
    });
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText('Test capture')).toBeInTheDocument();
    expect(screen.queryByText('system query')).toBeNull();
  });

  it('capture input creates an item on Enter', async () => {
    const s = await setup();
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    const input = screen.getByPlaceholderText(/capture a thought/i);
    fireEvent.change(input, { target: { value: 'New idea' } });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      // Advance timers past the store async + re-render
      vi.advanceTimersByTime(500);
    });
    expect(await screen.findByText('New idea')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('E archives the focused item (it leaves the list) and toast offers undo', async () => {
    const s = await setup();
    await act(async () => {
      await s.getState().captureToInbox('Item to archive');
    });
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText('Item to archive')).toBeInTheDocument();

    // Press E to archive item 0 (focused by default)
    await act(async () => {
      fireEvent.keyDown(window, { key: 'e' });
      vi.advanceTimersByTime(200);
    });

    // Wait for store to remove item from inboxObjects
    await waitFor(() => {
      expect(screen.queryByText('Item to archive')).not.toBeInTheDocument();
    }, { timeout: 3000 });

    // Toast with 'Archived' and Undo button should appear
    expect(screen.getByLabelText('Notifications')).toHaveTextContent(/archived/i);

    // Click Undo → item restores
    await act(async () => {
      screen.getByRole('button', { name: /undo/i }).click();
      vi.advanceTimersByTime(500);
    });
    expect(await screen.findByText('Item to archive')).toBeInTheDocument();
  }, 10000);

  it('files at once, and a second press of the key before the list has heard does it once', async () => {
    const s = await setup();
    await act(async () => { await s.getState().captureToInbox('Only once'); });
    const archive = vi.fn(s.getState().inboxArchive);
    s.setState({ inboxArchive: archive });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Only once')).toBeInTheDocument();
    act(() => {
      fireEvent.keyDown(window, { key: 'e' });
      fireEvent.keyDown(window, { key: 'e' });
    });
    expect(archive).toHaveBeenCalledOnce(); // no timer ran: nothing waits for an animation
  }, 10000);

  it('files each of two captures filed in quick succession', async () => {
    const s = await setup();
    await act(async () => { await s.getState().captureToInbox('First'); await s.getState().captureToInbox('Second'); });
    const archive = vi.fn(s.getState().inboxArchive);
    s.setState({ inboxArchive: archive });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('First')).toBeInTheDocument();
    const press = (key: string) => act(() => { fireEvent.keyDown(window, { key }); });
    press('e'); press('ArrowDown'); press('e');
    expect(new Set(archive.mock.calls.map(([id]) => id)).size).toBe(2);
    await waitFor(() => expect(screen.getByText('Inbox zero')).toBeInTheDocument(), { timeout: 3000 });
  }, 10000);

  it('⌘Z undoes the last step while its toast shows', async () => {
    const s = await setup();
    await act(async () => { await s.getState().captureToInbox('Undo me'); });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Undo me')).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(window, { key: 'e' });
      vi.advanceTimersByTime(200);
    });
    await waitFor(() => expect(screen.getByLabelText('Notifications')).toHaveTextContent(/archived/i), { timeout: 3000 });

    await act(async () => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); });

    expect(await screen.findByText('Undo me')).toBeInTheDocument();
    expect(screen.getByLabelText('Notifications')).toBeEmptyDOMElement();
  }, 10000);

  it("names this computer's undo keys in the hint row and the undo toast", async () => {
    // jsdom is not a Mac: the hints read Ctrl, as on Windows and Linux.
    const s = await setup();
    await act(async () => { await s.getState().captureToInbox('Hint me'); });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Hint me')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+Z')).toBeInTheDocument();
    expect(screen.queryByText('⌘Z')).toBeNull();
    await act(async () => {
      fireEvent.keyDown(window, { key: 'e' });
      vi.advanceTimersByTime(200);
    });
    await waitFor(() => expect(screen.getByLabelText('Notifications')).toHaveTextContent('Ctrl+Z'), { timeout: 3000 });
  }, 10000);

  it('T opens the type picker and filing converts + clears from inbox', async () => {
    const s = await setup();
    await act(async () => {
      await s.getState().captureToInbox('Type me');
    });
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText('Type me')).toBeInTheDocument();

    // Press T to open type picker
    await act(async () => {
      fireEvent.keyDown(window, { key: 't' });
    });

    // Type picker should be open with "File as…" title
    expect(await screen.findByText('File as…')).toBeInTheDocument();

    // Pick first option in the palette list
    const paletteDlg = screen.getByRole('dialog', { name: /file as/i });
    const rows = Array.from(paletteDlg.querySelectorAll('[role="option"]')) as HTMLElement[];
    expect(rows.length).toBeGreaterThan(0);

    await act(async () => {
      rows[0].click();
      vi.advanceTimersByTime(200);
    });

    // Wait for store to remove item from inbox
    await waitFor(() => {
      expect(screen.queryByText('Type me')).not.toBeInTheDocument();
    }, { timeout: 3000 });

    // Toast should show "Filed as X"
    expect(screen.getByText(/filed as/i)).toBeInTheDocument();
  }, 10000);

  it('app shortcuts (⌘T, ⌃L) are left to the app: no inbox picker opens', async () => {
    const s = await setup();
    await act(async () => { await s.getState().captureToInbox('Leave me'); });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Leave me')).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(window, { key: 't', metaKey: true });
      fireEvent.keyDown(window, { key: 'l', ctrlKey: true });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('L opens the link picker, filtering objects, and links + clears', async () => {
    const s = await setup();
    // Create a capture item
    await act(async () => {
      await s.getState().captureToInbox('Link me');
    });
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText('Link me')).toBeInTheDocument();

    // Press L to open link picker
    await act(async () => {
      fireEvent.keyDown(window, { key: 'l' });
    });

    // Link picker should be open with "Link to…" title
    expect(await screen.findByText('Link to…')).toBeInTheDocument();

    // Filter input should be present and focused
    expect(screen.getByPlaceholderText(/filter objects/i)).toBeInTheDocument();

    // Escape closes the picker
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    await waitFor(() => {
      expect(screen.queryByText('Link to…')).not.toBeInTheDocument();
    });
  }, 10000);

  it('a digit types in the link filter instead of picking a row; ⌘1–9 picks, the app behind keeps its tabs', async () => {
    const s = await setup();
    await act(async () => {
      await s.getState().captureToInbox('Link me');
      await s.getState().createObjectTitled('Room 2 plans');
    });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Link me')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(window, { key: 'l' }); });
    const filter = await screen.findByRole('textbox', { name: 'Filter objects' });
    const mod = isMac() ? { metaKey: true } : { ctrlKey: true };
    expect(screen.getByRole('option', { name: /Room 2 plans/ })).toHaveTextContent(isMac() ? '⌘1' : 'Ctrl+1');

    // The digit is left to the field: not prevented, nothing picked.
    expect(fireEvent.keyDown(filter, { key: '2', code: 'Digit2' })).toBe(true);
    fireEvent.change(filter, { target: { value: '2' } });
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(screen.getByRole('dialog', { name: /link to/i })).toBeInTheDocument();
    expect(filter).toHaveValue('2');
    expect(screen.getByText('Link me')).toBeInTheDocument();

    // ⌘1 picks the first row, and stops there (⌘1 would switch tabs behind the dialog).
    const appKeys = vi.fn();
    window.addEventListener('keydown', appKeys);
    expect(fireEvent.keyDown(filter, { key: '1', code: 'Digit1', ...mod })).toBe(false);
    window.removeEventListener('keydown', appKeys);
    expect(appKeys).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Link me')).not.toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getByText('Linked to Room 2 plans')).toBeInTheDocument();
  }, 10000);

  it('in File as…, which has no filter, a plain digit still picks the type', async () => {
    const s = await setup();
    await act(async () => { await s.getState().captureToInbox('Type me'); });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Type me')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(window, { key: 't' }); });
    const first = (await screen.findAllByRole('option'))[0];
    expect(first).toHaveTextContent('1');
    await act(async () => { fireEvent.keyDown(window, { key: '1', code: 'Digit1' }); });
    await waitFor(() => expect(screen.queryByText('Type me')).not.toBeInTheDocument(), { timeout: 3000 });
  }, 10000);

  it('Undo after a link filing takes the link out of the other note', async () => {
    const s = await setup();
    await act(async () => {
      await s.getState().createObject(s.getState().pageTypeId, 'Reading list');
      await s.getState().captureToInbox('Thinking in Systems');
    });
    render(<NavProvider><WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider></NavProvider>);
    expect(await screen.findByText('Thinking in Systems')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(window, { key: 'l' }); });
    const picker = await screen.findByRole('dialog', { name: /link to/i });
    await act(async () => {
      (Array.from(picker.querySelectorAll('[role="option"]')) as HTMLElement[]).find((b) => b.textContent?.includes('Reading list'))!.click();
      vi.advanceTimersByTime(200);
    });
    await waitFor(() => expect(screen.getByText(/linked to reading list/i)).toBeInTheDocument(), { timeout: 3000 });

    await act(async () => {
      screen.getByRole('button', { name: /undo/i }).click();
      vi.advanceTimersByTime(500);
    });

    expect(await screen.findByText('Thinking in Systems')).toBeInTheDocument();
    const captureId = s.getState().inboxObjects[0].id;
    expect(await s.getState().getBacklinks(captureId)).toEqual([]);
  }, 10000);

  it('celebrates inbox zero when the last capture was just filed', async () => {
    const s = await setup();
    await act(async () => {
      await s.getState().captureToInbox('Last one');
    });
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText('Last one')).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(window, { key: 'e' });
      vi.advanceTimersByTime(200);
    });
    const title = await screen.findByText('Inbox zero', {}, { timeout: 3000 });
    expect(title.closest('.an-empty')).toHaveClass('ibx-zero--cleared');
  }, 10000);

  it('an inbox that opens empty shows inbox zero without the celebration', async () => {
    const s = await setup();
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByText('Inbox zero').closest('.an-empty')).not.toHaveClass('ibx-zero--cleared');
  });

  it('shows inbox zero when empty', async () => {
    const s = await setup();
    render(
      <NavProvider>
        <WorkspaceProvider store={s}><InboxView /><Toaster /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByText('Inbox zero')).toBeInTheDocument();
    expect(screen.getByText(/everything is filed/i)).toBeInTheDocument();
  });
});
