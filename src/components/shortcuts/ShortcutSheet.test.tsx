import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act, cleanup, waitFor } from '@testing-library/react';
import { resetKeys, setKeys } from '../../lib/keymap/keymap';
import { ShortcutSheet } from './ShortcutSheet';

const asMac = (mac = true) => Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: mac ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6)' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
/** The keycaps of the row named `what`, each way to type it joined. */
const keysOf = (what: string) => {
  const row = screen.getAllByText(what).map((el) => el.closest('li')).find(Boolean)!;
  return [...row.querySelectorAll('.hotkey')].map((h) => [...h.querySelectorAll('kbd')].map((k) => k.textContent).join(''));
};

beforeEach(() => {
  localStorage.clear();
  resetKeys();
  asMac();
});

describe('ShortcutSheet', () => {
  it('opens as a dialog with the search field focused, grouped like the keyboard guide', () => {
    render(<ShortcutSheet onClose={vi.fn()} onOpenSettings={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('searchbox', { name: 'Search shortcuts' })).toHaveFocus();
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent))
      .toEqual(['Anywhere in Annoto', 'From any app', 'Writing', 'Tables', 'Home', 'Weekly review', 'Calendar', 'An open image', 'Tasks', 'Inbox']);
    expect(keysOf('Search or create')).toEqual(['⌘K']);
    expect(keysOf('Link an object')).toEqual(['[[', '@']);
  });

  it('shows the keys chosen in Settings › Keyboard, and Ctrl off a Mac', () => {
    setKeys('newTab', 'Mod+KeyY');
    asMac(false);
    render(<ShortcutSheet onClose={vi.fn()} onOpenSettings={vi.fn()} />);
    expect(keysOf('New tab')).toEqual(['CtrlY']);
    expect(keysOf('Keyboard shortcuts')).toEqual(['Ctrl/']);
  });

  it('follows a shortcut changed while it is open', () => {
    render(<ShortcutSheet onClose={vi.fn()} onOpenSettings={vi.fn()} />);
    act(() => setKeys('search', 'Mod+KeyP'));
    expect(keysOf('Search or create')).toEqual(['⌘P']);
  });

  it('typing narrows the list; with no match it says so', () => {
    render(<ShortcutSheet onClose={vi.fn()} onOpenSettings={vi.fn()} />);
    const search = screen.getByRole('searchbox', { name: 'Search shortcuts' });
    fireEvent.change(search, { target: { value: 'column' } });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Tables', 'Tasks']);
    expect(screen.getByText('Add a column left')).toBeInTheDocument();
    expect(screen.queryByText('Search or create')).toBeNull();
    fireEvent.change(search, { target: { value: 'spaceship' } });
    expect(screen.getByText('No shortcut matches')).toBeInTheDocument();
  });

  it('Esc and a click outside close it; a click inside does not', async () => {
    const onClose = vi.fn();
    render(<ShortcutSheet onClose={onClose} onOpenSettings={vi.fn()} />);
    fireEvent.click(screen.getByText('Writing'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search shortcuts' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1); // a key closes at once
    cleanup();

    const again = vi.fn();
    render(<ShortcutSheet onClose={again} onOpenSettings={vi.fn()} />);
    fireEvent.pointerDown(window);
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(again).not.toHaveBeenCalled(); // a click fades it out first
    await waitFor(() => expect(again).toHaveBeenCalledTimes(1));
  });

  it('the close button and the Settings link do what they say', async () => {
    const onClose = vi.fn();
    const onOpenSettings = vi.fn();
    render(<ShortcutSheet onClose={onClose} onOpenSettings={onOpenSettings} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change shortcuts' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
