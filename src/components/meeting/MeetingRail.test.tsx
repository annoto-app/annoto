import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import type { ListenClient, ListenEvent, ModelState, Permissions } from '../../lib/listen/types';
import { createListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import { RECORDING_SEEK_EVENT, lastRecording, type MeetingRecordingAttrs } from '../../lib/editor/MeetingRecordingNode';
import { MeetingRail } from './MeetingRail';

async function setup({ recording = null as MeetingRecordingAttrs | null, summaryModel = { state: 'ready' } as ModelState, model = { state: 'ready' } as ModelState } = {}) {
  let listener: ((e: ListenEvent) => void) | null = null;
  const client = {
    check: vi.fn(async () => ({ supported: true, model, summaryModel , permissions: { mic: 'granted', call: 'askable' } as Permissions })),
    summaryPart: vi.fn(async () => ({ notes: '', moments: [] })), summaryWhole: vi.fn(async () => ({ summary: '', key_moments: [] })),
    start: vi.fn(async () => {}), stop: vi.fn(async () => {}), status: vi.fn(async () => ({ running: false })), audio: vi.fn(async () => ''),
    retryModel: vi.fn(async () => {}), resetMic: vi.fn(async () => {}), checkAudio: vi.fn(async () => {}), onCheck: vi.fn(async () => () => {}),
    onEvent: vi.fn(async (cb: (e: ListenEvent) => void) => { listener = cb; return () => {}; }),
  } satisfies ListenClient;
  const store = createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => 'a', setRecordingSummary: async () => {}, now: () => new Date(2026, 9, 19, 10), storage: null });
  await store.getState().init();
  const emit = (e: ListenEvent) => act(() => { listener?.(e); });
  const view = render(<ListenProvider store={store}><MeetingRail noteId="n1" recording={recording} /></ListenProvider>);
  return { store, client, emit, ...view };
}

async function recordingHere(view: Awaited<ReturnType<typeof setup>>, transcribing = true) {
  await act(() => view.store.getState().start('n1', 'Sync'));
  view.emit({ type: 'started', mic: true, system: true, transcribing });
}

const started = new Date(2026, 9, 19, 10, 0, 0).toISOString();
const block = (over: Partial<MeetingRecordingAttrs> = {}): MeetingRecordingAttrs => ({
  recordingId: 'r1', attachmentId: 'a1', title: '', duration: 600, peaks: null, startedAt: started,
  lines: [{ source: 'mic', text: 'Hi.', at: 0 }], summary: null, moments: null, ...over,
});
const conversation = () => within(screen.getByRole('log', { name: 'Transcript so far' }));

describe('MeetingRail while recording', () => {
  it('the live transcript: turns with their time, the line being said, Hide', async () => {
    const view = await setup();
    await recordingHere(view);
    expect(screen.getByRole('heading', { name: 'Live transcript' })).toBeInTheDocument();
    view.emit({ type: 'text', source: 'mic', final: true, text: 'Hello everyone.', at: 1 });
    view.emit({ type: 'text', source: 'mic', final: true, text: 'Can you hear me?', at: 3 });
    view.emit({ type: 'text', source: 'system', final: false, text: 'Sampl', at: 5 });
    expect(conversation().getAllByText('You')).toHaveLength(1);
    expect(conversation().getByText('Hello everyone.').closest('li')).toBe(conversation().getByText('Can you hear me?').closest('li'));
    expect(screen.getByRole('log', { name: 'Transcript so far' })).toHaveAttribute('aria-relevant', 'additions');
    expect(conversation().getByText('Sampl').closest('li')).toHaveAttribute('aria-hidden', 'true');
    expect(conversation().getByText('10:00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(view.store.getState().railHidden).toBe(true);
    expect(screen.queryByRole('heading', { name: 'Live transcript' })).toBeNull();
  });

  it('before anyone speaks it says it is listening; without the model, when the transcript comes', async () => {
    const view = await setup();
    await act(() => view.store.getState().start('n1', 'Sync'));
    expect(screen.getByText('Starting the microphone and the call…')).toBeInTheDocument();
    view.emit({ type: 'started', mic: true, system: true, transcribing: true });
    expect(screen.getByText('Listening — the transcript appears as people speak.')).toBeInTheDocument();
    view.unmount();
    const deferred = await setup({ model: { state: 'downloading', progress: 0.2 } });
    await recordingHere(deferred, false);
    expect(screen.getByText('The speech model is still downloading — the transcript is written when you stop.')).toBeInTheDocument();
  });

  it('scrolled up, new lines do not pull you down: Latest brings you back', async () => {
    const view = await setup();
    await recordingHere(view);
    view.emit({ type: 'text', source: 'mic', final: true, text: 'First.', at: 1 });
    const list = screen.getByRole('log', { name: 'Transcript so far' });
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 200 });
    view.emit({ type: 'text', source: 'system', final: true, text: 'Second.', at: 9 });
    expect(list.scrollTop).toBe(1000);
    list.scrollTop = 790;
    fireEvent.scroll(list);
    view.emit({ type: 'text', source: 'mic', final: true, text: 'Third.', at: 70 });
    expect(list.scrollTop).toBe(790);
    fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
    expect(list.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull();
  });

  it('a recording in another note leaves this note its summary', async () => {
    const view = await setup({ recording: block({ summary: 'The release moves to Friday.' }) });
    await act(() => view.store.getState().start('n2', 'Other'));
    expect(screen.queryByRole('heading', { name: 'Live transcript' })).toBeNull();
    expect(screen.getByText('The release moves to Friday.')).toBeInTheDocument();
  });
});

describe('MeetingRail after the recording', () => {
  it('the summary, then key moments; a time plays the recording from there', async () => {
    await setup({ recording: block({ summary: 'The release moves to Friday.', moments: [{ at: '01:05', title: 'Release', line: 'Moved to Friday.' }] }) });
    expect(screen.getByRole('heading', { name: 'Summary' })).toBeInTheDocument();
    expect(screen.getByText('The release moves to Friday.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Key moments' })).toBeInTheDocument();
    expect(screen.getByText('Release')).toBeInTheDocument();
    expect(screen.getByText('Moved to Friday.')).toBeInTheDocument();
    const seeks: unknown[] = [];
    const listen = (e: Event) => seeks.push((e as CustomEvent).detail);
    document.addEventListener(RECORDING_SEEK_EVENT, listen);
    fireEvent.click(screen.getByRole('button', { name: 'Play from 1:05' }));
    document.removeEventListener(RECORDING_SEEK_EVENT, listen);
    expect(seeks).toEqual([{ recordingId: 'r1', seconds: 65 }]);
  });

  it('a summary can be written again from the lines, once its model is ready', async () => {
    const { store } = await setup({ recording: block({ summary: 'A wrong summary.' }) });
    const summarize = vi.fn(async () => {});
    act(() => store.setState({ summarize }));
    fireEvent.click(screen.getByRole('button', { name: 'Summarize again' }));
    await waitFor(() => expect(summarize).toHaveBeenCalledWith('n1', 'r1', block().lines));
    act(() => store.setState({ summaryModel: { state: 'downloading', progress: 0.3 } }));
    expect(screen.queryByRole('button', { name: 'Summarize again' })).toBeNull();
    expect(screen.getByText('A wrong summary.')).toBeInTheDocument();
  });

  it('while it is made: Writing the summary…', async () => {
    const { store } = await setup({ recording: block() });
    act(() => store.setState({ summarizing: { noteId: 'n1', recordingId: 'r1' } }));
    expect(screen.getByText('Writing the summary…')).toBeInTheDocument();
  });

  it('on failure: the reason and Try again', async () => {
    const { store } = await setup({ recording: block() });
    const summarize = vi.fn(async () => {});
    act(() => store.setState({ summarize, summaryError: { noteId: 'n1', recordingId: 'r1', message: 'the summary engine did not start' } }));
    expect(screen.getByText("Couldn't write the summary (the summary engine did not start).")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(summarize).toHaveBeenCalledWith('n1', 'r1', block().lines));
  });

  it('no summary yet: Summarize when its model is ready, a word when it is not', async () => {
    const { store } = await setup({ recording: block() });
    const summarize = vi.fn(async () => {});
    act(() => store.setState({ summarize }));
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    await waitFor(() => expect(summarize).toHaveBeenCalledWith('n1', 'r1', block().lines));
    act(() => store.setState({ summaryModel: { state: 'downloading', progress: 0.3 } }));
    expect(screen.getByText('The summary comes when its model is ready.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
  });
});

describe('MeetingRail when the summary model could not be fetched', () => {
  it('says why and offers Try again, which fetches it again and leaves the speech model alone', async () => {
    const { store, client } = await setup({ recording: block(), summaryModel: { state: 'failed', message: 'HTTP 503 for Qwen3.5-2B-Q4_K_M.gguf' } });
    expect(screen.getByText("Couldn't get the summary model (HTTP 503 for Qwen3.5-2B-Q4_K_M.gguf).")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(client.retryModel).toHaveBeenCalled());
    expect(store.getState().summaryModel.state).toBe('downloading');
    expect(store.getState().model.state).toBe('ready');
  });
});

describe('MeetingRail where summaries cannot be made', () => {
  it('says so, with nothing to retry or start', async () => {
    await setup({ recording: block(), summaryModel: { state: 'unavailable' } });
    expect(screen.getByText('Summaries are not available on this computer.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again|Summarize/ })).toBeNull();
  });
});

describe('lastRecording', () => {
  it('reads the last recording block of the note', () => {
    const doc = { type: 'doc', content: [
      { type: 'meetingRecording', attrs: { ...block({ recordingId: 'old' }) } },
      { type: 'paragraph' },
      { type: 'meetingRecording', attrs: { ...block({ recordingId: 'new' }) } },
    ] };
    expect(lastRecording(doc)?.recordingId).toBe('new');
    expect(lastRecording({ type: 'doc', content: [{ type: 'paragraph' }] })).toBeNull();
  });
});
