import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import type { ListenClient, ListenEvent, ModelState, Permissions } from '../../lib/listen/types';
import { createListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import { RecordingStrip } from './RecordingStrip';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }

async function setup({ supported = true, model = { state: 'ready' } as ModelState } = {}) {
  let listener: ((e: ListenEvent) => void) | null = null;
  const client = {
    check: vi.fn(async () => ({ supported, model, summaryModel: { state: 'ready' } as ModelState , permissions: { mic: 'granted', call: 'askable' } as Permissions })),
    summaryPart: vi.fn(async () => ({ notes: '', moments: [] })), summaryWhole: vi.fn(async () => ({ summary: '', key_moments: [] })),
    start: vi.fn(async () => {}), stop: vi.fn(async () => {}), status: vi.fn(async () => ({ running: false })), audio: vi.fn(async () => ''),
    retryModel: vi.fn(async () => {}), resetMic: vi.fn(async () => {}), checkAudio: vi.fn(async () => {}), onCheck: vi.fn(async () => () => {}),
    onEvent: vi.fn(async (cb: (e: ListenEvent) => void) => { listener = cb; return () => {}; }),
  } satisfies ListenClient;
  const store = createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => 'a', setRecordingSummary: async () => {}, now: () => new Date(2026, 9, 19, 10), storage: null });
  await store.getState().init();
  const emit = (e: ListenEvent) => act(() => { listener?.(e); });
  const view = render(<NavProvider><NavProbe /><ListenProvider store={store}><RecordingStrip noteId="n1" noteTitle="Sync" /></ListenProvider></NavProvider>);
  return { store, client, emit, ...view };
}


async function recording(view: Awaited<ReturnType<typeof setup>>, transcribing = true) {
  fireEvent.click(screen.getByRole('button', { name: 'Record' }));
  await waitFor(() => expect(view.client.start).toHaveBeenCalled());
  view.emit({ type: 'started', mic: true, system: true, transcribing });
}

describe('RecordingStrip', () => {
  it('Record starts recording into this note, with no language to choose', async () => {
    const { client } = await setup();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Transcribed on this computer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(client.start).toHaveBeenCalledWith());
  });

  it("shows the model's progress under Record, and Try again on failure", async () => {
    const { client, emit } = await setup({ model: { state: 'downloading', progress: 0.45 } });
    expect(screen.getByText('Getting the speech model ready')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Speech model' })).toHaveAttribute('aria-valuenow', '45');
    expect(screen.getByRole('button', { name: 'Record' })).toBeEnabled();
    emit({ type: 'model', state: 'failed', message: 'HTTP 503 for encoder.int8.onnx' });
    expect(screen.getByText("Couldn't get the speech model (HTTP 503 for encoder.int8.onnx).")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(client.retryModel).toHaveBeenCalled());
    emit({ type: 'model', state: 'ready' });
    expect(screen.queryByText(/speech model/)).toBeNull();
    expect(screen.getByText('Transcribed on this computer')).toBeInTheDocument();
  });

  it('while recording: the capsule — the dot, the time, the waveform of both sides, Stop — and the notice', async () => {
    const view = await setup();
    await recording(view);
    const capsule = screen.getByRole('region', { name: 'Recording' });
    expect(capsule.querySelector('.rec-capsule__dot')).not.toBeNull();
    expect(capsule.querySelector('.rec-capsule__time')).not.toBeNull();
    view.emit({ type: 'level', mic: 0.6, system: 0.2 });
    view.emit({ type: 'level', mic: 0.1, system: 0.9 });
    const bars = capsule.querySelectorAll<HTMLElement>('.rec-capsule__wave i');
    expect(bars).toHaveLength(48);
    expect(bars[46].style.transform).toBe('scaleY(0.6)');
    expect(bars[47].style.transform).toBe('scaleY(0.9)');
    expect(screen.getByText("Let the others know you're recording.")).toBeInTheDocument();
    expect(screen.queryByRole('log')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(view.client.stop).toHaveBeenCalled());
  });

  it('Transcript shows only while the column is hidden, and opens it again', async () => {
    const view = await setup();
    await recording(view);
    expect(screen.queryByRole('button', { name: 'Transcript' })).toBeNull();
    act(() => view.store.getState().setRailHidden(true));
    fireEvent.click(screen.getByRole('button', { name: 'Transcript' }));
    expect(view.store.getState().railHidden).toBe(false);
    expect(screen.queryByRole('button', { name: 'Transcript' })).toBeNull();
  });

  it('when it is done: a line saying so, Show to reach the transcript, and a dismiss', async () => {
    const view = await setup();
    const note = document.body.appendChild(document.createElement('div'));
    note.innerHTML = '<div class="ProseMirror"><p>Agenda</p><div class="rec-block">old</div><div class="rec-block">new</div><p>After</p></div>';
    const scrolled = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    await recording(view);
    view.emit({ type: 'text', source: 'mic', final: true, text: 'Hello.', at: 0 });
    view.emit({ type: 'stopped', audio: null, seconds: 1920, transcribed: true });
    await waitFor(() => expect(screen.getByText('Transcript added to this note · 32 min')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(scrolled).toHaveBeenCalled();
    expect(scrolled.mock.contexts[0]).toHaveTextContent('new');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Transcript added/)).toBeNull();
    note.remove();
    Element.prototype.scrollIntoView = original;
  });

  it('a recording kept without a transcript, or nothing kept, says so plainly', async () => {
    const { store } = await setup();
    act(() => store.setState({ finished: { noteId: 'n1', seconds: 3600, kind: 'recording' } }));
    expect(screen.getByText('Recording added to this note · 1 h')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show' })).toBeInTheDocument();
    act(() => store.setState({ finished: { noteId: 'n1', seconds: 4, kind: 'nothing' } }));
    expect(screen.getByText('Nothing was heard — the note is unchanged.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show' })).toBeNull();
  });

  it('while it starts it says so, not that it is listening', async () => {
    const view = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(view.client.start).toHaveBeenCalled());
    expect(screen.getByText('Getting ready…')).toBeInTheDocument();
  });

  it('in another note it points to the one recording', async () => {
    const { store } = await setup();
    await act(() => store.getState().start('n2', 'Other'));
    fireEvent.click(screen.getByRole('button', { name: 'Recording in Other' }));
    expect(captured).toEqual({ kind: 'object', objectId: 'n2' });
  });

  it('Set up recording opens Settings at Meeting recording while something is missing', async () => {
    const { store } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Set up recording' }));
    expect(captured).toEqual({ kind: 'settings', section: 'recording' });
    act(() => store.setState({ callAudio: 'asked' }));
    expect(screen.queryByRole('button', { name: 'Set up recording' })).toBeNull();
  });

  it('nothing shows where recording is not supported', async () => {
    const { container } = await setup({ supported: false });
    expect(container.querySelector('.rec')).toBeNull();
  });
});
