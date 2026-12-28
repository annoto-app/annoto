import { describe, it, expect, afterEach, vi } from 'vitest';
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '1.2.3' }));
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { SettingsSection, ViewTarget } from '../../lib/nav/target';
import { createListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenClient } from '../../lib/listen/types';
import { SyncProvider } from '../../stores/SyncContext';
import type { DesktopSync } from '../../lib/sync/desktopSync';
import { SettingsView } from './SettingsView';
import { firstWeekday } from '../../lib/date/firstWeekday';
import { stubPhone } from '../../hooks/testPhone';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }

/** Shows the tab's own target, as MainPane does. */
function Current() {
  const { currentTarget } = useNav();
  return currentTarget.kind === 'settings' ? <SettingsView target={currentTarget} /> : null;
}

async function listenStore(ready: boolean) {
  const client = {
    check: async () => ({ supported: true, model: { state: ready ? 'ready' as const : 'missing' as const }, summaryModel: { state: 'ready' as const }, permissions: { mic: 'granted' as const, call: 'askable' as const } }),
    checkAudio: async () => {}, onCheck: async () => () => {},
    start: async () => {}, stop: async () => {}, status: async () => ({ running: false }), audio: async () => '', onEvent: async () => () => {},
    retryModel: async () => {}, resetMic: async () => {}, summaryPart: async () => ({ notes: '', moments: [] }), summaryWhole: async () => ({ summary: '', key_moments: [] }),
  } satisfies ListenClient;
  const storage = new Map<string, string>([['annoto.listen.callAudio', 'asked']]);
  const store = createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(),
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: (k) => void storage.delete(k) } });
  await store.getState().init();
  return store;
}

async function renderSettings(ready: boolean, section?: 'calendars' | 'keyboard') {
  const store = await listenStore(ready);
  render(
    <ListenProvider store={store}>
      <NavProvider initial={{ kind: 'settings', section }}>
        <NavProbe />
        <Current />
      </NavProvider>
    </ListenProvider>,
  );
}

/** The web build: a sync controller and no desktop. */
function webController() {
  const status = { state: 'idle' as const, lastSyncAt: null, pending: 0, error: null };
  const scheduler = {
    start: () => {}, stop: async () => {}, pause: async () => {}, notifyWrite: () => {}, syncNow: async () => {},
    status: () => status, // a stable snapshot, as the real scheduler's
    subscribe: () => () => {},
  };
  return { scheduler, pending: async () => 0, changePassphrase: async () => {}, deviceId: 'd', keyStore: { clear: async () => {} }, db: { wipe: async () => {} }, markLocking: async () => {}, reload: () => {} };
}

async function renderWeb(section?: SettingsSection) {
  const store = await listenStore(true);
  render(
    <ListenProvider store={store}>
      <SyncProvider controller={webController()}>
        <NavProvider initial={{ kind: 'settings', section }}>
          <NavProbe />
          <Current />
        </NavProvider>
      </SyncProvider>
    </ListenProvider>,
  );
}

const ua = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent');
afterEach(() => { if (ua) Object.defineProperty(window.navigator, 'userAgent', ua); else Reflect.deleteProperty(window.navigator, 'userAgent'); });
const asMac = (mac: boolean) => Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: mac ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6)' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });

describe('SettingsView', () => {
  it('opens on Meeting recording when something is missing, otherwise on General', async () => {
    await renderSettings(false);
    expect(screen.getByRole('heading', { level: 2, name: 'Meeting recording' })).toBeInTheDocument();
    document.body.innerHTML = '';
    await renderSettings(true);
    expect(screen.getByRole('heading', { level: 2, name: 'General' })).toBeInTheDocument();
  });

  it('a section link shows that section in the same tab', async () => {
    await renderSettings(true);
    fireEvent.click(screen.getByRole('button', { name: 'Calendars' }));
    expect(captured).toEqual({ kind: 'settings', section: 'calendars' });
    expect(screen.getByRole('heading', { level: 2, name: 'Calendars' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calendars' })).toHaveAttribute('aria-current', 'true');
  });

  it('General holds the day weeks start on: Monday until Sunday is chosen, kept on this device', async () => {
    localStorage.clear();
    await renderSettings(true);
    const days = screen.getByRole('radiogroup', { name: 'Weeks start on' });
    expect(within(days).getByRole('radio', { name: 'Monday' })).toBeChecked();
    fireEvent.click(within(days).getByRole('radio', { name: 'Sunday' }));
    expect(within(days).getByRole('radio', { name: 'Sunday' })).toBeChecked();
    expect(firstWeekday()).toBe(0);
    localStorage.clear();
  });

  it('lists the sections in three groups, each with its icon', async () => {
    await renderWeb();
    const inGroup = (name: string) => within(screen.getByRole('group', { name })).getAllByRole('button').map((b) => b.querySelector('.an-side__label')?.textContent);
    expect(inGroup('Annoto')).toEqual(['General', 'Types', 'Keyboard', 'AI']);
    expect(inGroup('Your day')).toEqual(['Home', 'Calendars', 'Meeting recording', 'Dictation']);
    expect(inGroup('Your data')).toEqual(['Import', 'Export', 'Sync']);
    const sections = within(screen.getByRole('navigation', { name: 'Settings sections' })).getAllByRole('button');
    expect(sections.every((b) => b.querySelector('.an-side__icon svg'))).toBe(true);
  });

  it('brings the open section to the middle of the row when the row scrolls (a narrow window)', async () => {
    const box = (prop: 'offsetLeft' | 'offsetWidth' | 'clientWidth', value: (el: HTMLElement) => number) =>
      vi.spyOn(HTMLElement.prototype, prop, 'get').mockImplementation(function (this: HTMLElement) { return value(this); });
    const spies = [
      box('offsetLeft', (el) => (el.textContent === 'Calendars' ? 900 : 0)),
      box('offsetWidth', () => 100),
      box('clientWidth', () => 400),
    ];
    await renderSettings(true, 'keyboard');
    fireEvent.click(screen.getByRole('button', { name: 'Calendars' }));
    expect(document.querySelector('.settings__groups')?.scrollLeft).toBe(750);
    spies.forEach((s) => s.mockRestore());
  });

  it('the Meeting recording link wears the dot while something is missing', async () => {
    await renderSettings(false, 'calendars');
    expect(screen.getByRole('button', { name: /^Meeting recording/ }).querySelector('.an-side__dot')).not.toBeNull();
  });

  it('General chooses the theme and shows the launcher shortcut', async () => {
    localStorage.clear();
    asMac(true);
    await renderSettings(true);
    const theme = screen.getByRole('radiogroup', { name: 'Theme' });
    expect(theme).toHaveTextContent('Light');
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(localStorage.getItem('annoto-theme')).toBe('dark');
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(screen.getByText('⌘⌥A')).toBeInTheDocument();
    document.body.innerHTML = '';
    asMac(false);
    await renderSettings(true);
    expect(screen.getByText('Win+Alt+A')).toBeInTheDocument();
  });

  it('General says which Annoto this is and that its data stays here', async () => {
    await renderSettings(true);
    expect(await screen.findByText('Annoto 1.2.3')).toBeInTheDocument();
    expect(screen.getByText(/stay on this computer/)).toBeInTheDocument();
  });

  it('Keyboard lists the shortcuts of the app, the Inbox and the editor', async () => {
    asMac(true);
    await renderSettings(true, 'keyboard');
    expect(screen.getByRole('heading', { level: 2, name: 'Keyboard' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'App' })).toHaveTextContent('Search or create⌘K');
    expect(screen.getByRole('list', { name: 'Inbox' })).toHaveTextContent('Archive the itemE');
    expect(screen.getByRole('list', { name: 'Editor' })).toHaveTextContent('Link a note[[or@');
    expect(screen.getByRole('list', { name: 'Editor' })).toHaveTextContent('Dictate');
    expect(screen.getByRole('list', { name: 'Editor' })).toHaveTextContent('⌘⇧D');
    document.body.innerHTML = '';
    asMac(false);
    await renderSettings(true, 'keyboard');
    expect(screen.getByRole('list', { name: 'App' })).toHaveTextContent('Search or createCtrlK');
  });

  it('stays on the section it opened on while things become ready', async () => {
    const store = await listenStore(false);
    render(
      <ListenProvider store={store}>
        <NavProvider initial={{ kind: 'settings' }}>
          <Current />
        </NavProvider>
      </ListenProvider>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Meeting recording' })).toBeInTheDocument();
    act(() => store.setState({ model: { state: 'ready' } }));
    expect(screen.getByRole('heading', { level: 2, name: 'Meeting recording' })).toBeInTheDocument();
  });

  it('the dot says what it means to a screen reader', async () => {
    await renderSettings(false, 'calendars');
    expect(screen.getByRole('button', { name: /^Meeting recording , needs setup$/ })).toBeInTheDocument();
  });

  it('shows Sync only where this build syncs (the web)', async () => {
    await renderSettings(true);
    expect(screen.queryByRole('button', { name: 'Sync' })).not.toBeInTheDocument();
    document.body.innerHTML = '';

    await renderWeb();
    fireEvent.click(screen.getByRole('button', { name: 'Sync' }));
    expect(captured).toEqual({ kind: 'settings', section: 'sync' });
    expect(screen.getByRole('heading', { level: 2, name: 'Sync' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lock this browser' })).toBeInTheDocument();
  });

  it('on the web, the desktop-only sections say so and offer nothing that cannot work', async () => {
    for (const [section, title, gone] of [
      ['ai', 'AI', 'Set up'],
      ['calendars', 'Calendars', 'Add calendar'],
      ['recording', 'Meeting recording', 'Test'],
    ] as const) {
      await renderWeb(section);
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
      expect(screen.getByText('Desktop app only')).toBeInTheDocument();
      expect(screen.queryByText(gone)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: `${title} , desktop app only` })).toBeInTheDocument();
      document.body.innerHTML = '';
    }
  });

  it('on the web, General and Keyboard leave out the launcher and dictation, which need the desktop app', async () => {
    await renderWeb('general');
    expect(screen.queryByText('Open the launcher from any app')).not.toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
    document.body.innerHTML = '';
    await renderWeb('keyboard');
    expect(screen.getByText('Search or create')).toBeInTheDocument();
    expect(screen.queryByText('Launcher, from any app')).not.toBeInTheDocument();
    expect(screen.queryByText('Dictate', { exact: true })).not.toBeInTheDocument();
  });

  it('shows Sync on the Mac too: set it up before it runs', async () => {
    const store = await listenStore(true);
    const desktop = { running: null, deps: { db: {}, keyStore: {}, transport: {}, configured: async () => false } } as unknown as DesktopSync;
    render(
      <ListenProvider store={store}>
        <SyncProvider controller={null} desktop={{ get: () => desktop, subscribe: () => () => {} }}>
          <NavProvider initial={{ kind: 'settings', section: 'sync' }}>
            <Current />
          </NavProvider>
        </SyncProvider>
      </ListenProvider>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Sync' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Server address')).toBeInTheDocument();
  });
});

describe('Settings on a phone', () => {
  it('starts with the list of sections, and each opens a page of its own', async () => {
    stubPhone(true);
    await renderWeb();
    const list = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(screen.queryByRole('region')).toBeNull();
    fireEvent.click(within(list).getByRole('button', { name: 'General' }));
    expect(screen.queryByRole('navigation', { name: 'Settings sections' })).toBeNull();
    expect(screen.getByRole('region', { name: 'General' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it('lists nothing that needs a keyboard or the desktop app', async () => {
    stubPhone(true);
    await renderWeb();
    expect(screen.queryByRole('button', { name: /keyboard|shortcuts/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /recording/i })).toBeNull();
  });
});
