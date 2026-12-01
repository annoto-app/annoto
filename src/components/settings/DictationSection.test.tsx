import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const invoke = vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: unknown) => invoke(cmd, args), isTauri: () => true }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }));

const { createListenStore } = await import('../../stores/useListenStore');
const { ListenProvider } = await import('../../stores/ListenContext');
const { NavProvider } = await import('../../stores/NavContext');
const { resetDictionaryCache } = await import('../../lib/dictation/vocabulary');
const { DictationSection } = await import('./DictationSection');
const { setAnywhere } = await import('../../lib/dictation/anywhere');
import type { ListenClient, ModelState } from '../../lib/listen/types';

async function setup(model: ModelState = { state: 'ready' }, summaryModel: ModelState = { state: 'ready' }) {
  const client = {
    check: vi.fn(async () => ({ supported: true, model, summaryModel, permissions: { mic: 'granted' as const, call: 'askable' as const } })),
    checkAudio: vi.fn(async () => {}), onCheck: vi.fn(async () => () => {}),
    start: vi.fn(async () => {}), stop: vi.fn(async () => {}), status: vi.fn(async () => ({ running: false })), audio: vi.fn(async () => ''),
    onEvent: vi.fn(async () => () => {}), retryModel: vi.fn(async () => {}), resetMic: vi.fn(async () => {}),
    summaryPart: vi.fn(async () => ({ notes: '', moments: [] })), summaryWhole: vi.fn(async () => ({ summary: '', key_moments: [] })),
  } satisfies ListenClient;
  const store = createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(),
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  await store.getState().init();
  render(<NavProvider initial={{ kind: 'settings', section: 'dictation' }}><ListenProvider store={store}><DictationSection /></ListenProvider></NavProvider>);
}

const realAgent = navigator.userAgent;
const asAgent = (value: string) => Object.defineProperty(navigator, 'userAgent', { value, configurable: true });
const asMac = (mac: boolean) => asAgent(mac ? 'Mozilla/5.0 (Macintosh)' : 'Mozilla/5.0 (X11; Linux)');

beforeEach(() => { localStorage.clear(); resetDictionaryCache(); invoke.mockClear(); });
afterEach(() => { Object.defineProperty(navigator, 'userAgent', { value: realAgent, configurable: true }); document.body.innerHTML = ''; });

describe('DictationSection', () => {
  it('says it is ready, and shows the shortcut to change', async () => {
    asMac(true);
    await setup();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dictate: .*Change/ })).toBeInTheDocument();
  });

  it('while the models download it says so and leads to them', async () => {
    asMac(true);
    await setup({ state: 'downloading', progress: 0.3 }, { state: 'missing' });
    expect(screen.getByText('Downloading the models (30%)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Models and microphone' })).toBeInTheDocument();
  });

  it('dictation in any app turns on, and asks for Accessibility when Annoto may not type', async () => {
    asMac(true);
    invoke.mockImplementation(async (cmd: string) => (cmd === 'dictation_can_type' ? false : undefined));
    await setup();
    fireEvent.click(screen.getByRole('switch', { name: 'Dictate in any app' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('dictation_anywhere', { accelerator: 'CommandOrControl+shift+KeyD' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Allow' }));
    expect(invoke).toHaveBeenCalledWith('dictation_can_type', { ask: true });
  });

  it('on Windows dictation in other apps turns on with no permission to ask for', async () => {
    asAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    invoke.mockImplementation(async (cmd: string) => (cmd === 'dictation_can_type' ? true : undefined));
    await setAnywhere(false); // the macOS test above left it on
    invoke.mockClear();
    await setup();
    fireEvent.click(screen.getByRole('switch', { name: 'Dictate in any app' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('dictation_anywhere', { accelerator: 'CommandOrControl+shift+KeyD' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('dictation_can_type', { ask: false }));
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  });

  it('on Linux there is no dictation in other apps', async () => {
    asMac(false);
    await setup();
    expect(screen.queryByRole('switch', { name: 'Dictate in any app' })).toBeNull();
  });

  it('words are added once and removed', async () => {
    asMac(true);
    await setup();
    const field = screen.getByRole('textbox', { name: 'Add a word' });
    fireEvent.change(field, { target: { value: 'Quellmann' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Quellmann')).toBeInTheDocument();
    expect(field).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Quellmann' }));
    expect(screen.queryByText('Quellmann')).toBeNull();
  });
});
