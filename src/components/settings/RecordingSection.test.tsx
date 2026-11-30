import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }));
import { openUrl } from '@tauri-apps/plugin-opener';
import type { CallAudio, CheckLine, ListenClient, ModelState, Permissions } from '../../lib/listen/types';
import { createListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import { RecordingSection } from './RecordingSection';

interface Setup { model?: ModelState; summaryModel?: ModelState; permissions?: Permissions; callAudio?: CallAudio }

async function setup({ model = { state: 'ready' }, summaryModel = { state: 'ready' }, permissions = { mic: 'granted', call: 'askable' }, callAudio = 'heard' }: Setup = {}) {
  let line: ((l: CheckLine) => void) | null = null;
  const client = {
    check: vi.fn(async () => ({ supported: true, model, summaryModel, permissions })),
    checkAudio: vi.fn(async (_sources: 'mic' | 'call' | 'both', _seconds: number) => {}),
    onCheck: vi.fn(async (cb: (l: CheckLine) => void) => { line = cb; return () => {}; }),
    start: vi.fn(async () => {}), stop: vi.fn(async () => {}), status: vi.fn(async () => ({ running: false })), audio: vi.fn(async () => ''),
    onEvent: vi.fn(async () => () => {}), retryModel: vi.fn(async () => {}), resetMic: vi.fn(async () => {}),
    summaryPart: vi.fn(async () => ({ notes: '', moments: [] })), summaryWhole: vi.fn(async () => ({ summary: '', key_moments: [] })),
  } satisfies ListenClient;
  const saved = new Map<string, string>([['annoto.listen.callAudio', callAudio]]);
  const store = createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(),
    storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) } });
  await store.getState().init();
  render(<ListenProvider store={store}><RecordingSection /></ListenProvider>);
  const say = (l: CheckLine) => act(() => { line?.(l); });
  return { store, client, say };
}

beforeEach(() => vi.mocked(openUrl).mockClear());

describe('RecordingSection', () => {
  it('the models show their state, size and progress', async () => {
    await setup({ summaryModel: { state: 'downloading', progress: 0.45 } });
    expect(screen.getByText('Parakeet by NVIDIA, CC BY 4.0 · 670 MB · 25 languages')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Summary model' })).toHaveAttribute('aria-valuenow', '45');
    expect(screen.getByText("You can record already: what isn't ready yet is done when you stop.")).toBeInTheDocument();
    document.body.innerHTML = '';
    await setup({ model: { state: 'downloading', progress: 0.1 }, summaryModel: { state: 'missing' } });
    expect(screen.getByText(/after the speech model/)).toBeInTheDocument();
  });

  it('a failed model says why and Try again retries', async () => {
    const { client } = await setup({ summaryModel: { state: 'failed', message: 'HTTP 503 for Qwen3.5-2B-Q4_K_M.gguf' } });
    expect(screen.getByText('HTTP 503 for Qwen3.5-2B-Q4_K_M.gguf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(client.retryModel).toHaveBeenCalled());
  });

  it('no summary build says so without Try again', async () => {
    await setup({ summaryModel: { state: 'unavailable' } });
    expect(screen.getByText('Summaries are not available on this computer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText(/You can record already/)).toBeNull();
  });

  it('a denied microphone points to System Settings', async () => {
    await setup({ permissions: { mic: 'denied', call: 'askable' } });
    expect(screen.getByText(/^Off in System Settings/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Open System Settings' })[0]);
    expect(openUrl).toHaveBeenCalledWith('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
  });

  it('a microphone that stays off can be asked for again: macOS forgets, then asks', async () => {
    // An Allow given to an older (unsigned) build reads as off, though System Settings shows it on.
    const { client } = await setup({ permissions: { mic: 'denied', call: 'askable' } });
    expect(screen.getByText(/allowed for an earlier build/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(client.resetMic).toHaveBeenCalled());
    await waitFor(() => expect(client.checkAudio).toHaveBeenCalledWith('mic', 1));
  });

  it('says so when macOS will not forget', async () => {
    const { client } = await setup({ permissions: { mic: 'denied', call: 'askable' } });
    client.resetMic.mockRejectedValueOnce(new Error('tccutil: No such bundle identifier'));
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(await screen.findByText('tccutil: No such bundle identifier')).toBeInTheDocument();
    expect(client.checkAudio).not.toHaveBeenCalled();
  });

  it('a silent call stops asking once the person goes to System Settings', async () => {
    // macOS says nothing about call audio: the person acting on it is the only sign there is.
    const { store } = await setup({ callAudio: 'silent' });
    fireEvent.click(screen.getByRole('button', { name: 'Open System Settings' }));
    expect(openUrl).toHaveBeenCalledWith('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    expect(store.getState().callAudio).toBe('asked');
    expect(screen.queryByText(/The last call was silent/)).toBeNull();
  });

  it('a microphone allowed in System Settings shows up while the page stays open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { client } = await setup({ permissions: { mic: 'denied', call: 'askable' } });
      client.check.mockResolvedValue({ supported: true, model: { state: 'ready' }, summaryModel: { state: 'ready' }, permissions: { mic: 'granted', call: 'askable' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getAllByText('Allowed')).toHaveLength(2);
    expect(screen.queryByText(/^Off in System Settings/)).toBeNull();
  });

  it('Allow asks macOS through a short check', async () => {
    const { client, store, say } = await setup({ permissions: { mic: 'undetermined', call: 'askable' }, callAudio: 'never' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Allow' })[0]);
    await waitFor(() => expect(client.checkAudio).toHaveBeenCalledWith('mic', 1));
    say({ type: 'checked', mic: false, system: false });
    // At launch, as the section opens, and after the check.
    await waitFor(() => expect(client.check).toHaveBeenCalledTimes(3));
    say({ type: 'exited', code: 0 });
    fireEvent.click(screen.getAllByRole('button', { name: 'Allow' })[1]);
    await waitFor(() => expect(client.checkAudio).toHaveBeenCalledWith('call', 1));
    expect(store.getState().callAudio).toBe('asked');
  });

  it('the Test shows both sides and says what it heard', async () => {
    const { client, store, say } = await setup({ callAudio: 'asked' });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(client.checkAudio).toHaveBeenCalledWith('both', 5));
    say({ type: 'started', mic: true, system: true });
    say({ type: 'level', mic: 0.7, system: 0.2 });
    expect(screen.getByRole('meter', { name: 'You' })).toHaveAttribute('aria-valuenow', '70');
    expect(screen.getByRole('meter', { name: 'Others' })).toHaveAttribute('aria-valuenow', '20');
    say({ type: 'heard', source: 'system' });
    expect(store.getState().callAudio).toBe('heard');
    say({ type: 'checked', mic: true, system: false });
    expect(screen.getByText('Heard you')).toBeInTheDocument();
    expect(screen.getByText('Nothing from the call — play something and test again')).toBeInTheDocument();
  });

  it('Test and Allow wait while recording', async () => {
    const { store } = await setup({ permissions: { mic: 'undetermined', call: 'askable' }, callAudio: 'never' });
    act(() => store.setState({ status: 'recording' }));
    expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();
    for (const allow of screen.getAllByRole('button', { name: 'Allow' })) expect(allow).toBeDisabled();
  });

  it('permissions are hidden where there are none', async () => {
    await setup({ permissions: { mic: 'none', call: 'none' } });
    expect(screen.queryByRole('heading', { name: 'Permissions' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Test' })).toBeInTheDocument();
  });

  it('opening the section reads the permissions again', async () => {
    const { client } = await setup();
    await waitFor(() => expect(client.check).toHaveBeenCalledTimes(2));
  });

  it('the Test says when the devices are still opening, and keeps one place for what it heard', async () => {
    const { say } = await setup({ callAudio: 'asked' });
    expect(screen.getByRole('status', { name: 'Test result' })).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('Opening the microphone and the call…')).toBeInTheDocument();
    say({ type: 'started', mic: true, system: true });
    expect(screen.getByText('Say something, and play a sound in the call.')).toBeInTheDocument();
    say({ type: 'checked', mic: true, system: true });
    expect(screen.getByRole('status', { name: 'Test result' })).toHaveTextContent('Heard you');
  });
});
