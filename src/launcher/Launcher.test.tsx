import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { isoDayOf } from '../lib/date/day';

const invoke = vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => undefined);
const handlers = new Map<string, (e: { payload: unknown }) => void>();

vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: unknown) => invoke(cmd, args) }));
/** The main window's side: what it was asked, and what it answers (no answer: still waiting). */
type Asked = { id: number; op: string } & Record<string, unknown>;
let asked: Asked[] = [];
let answer: (req: Asked) => object | undefined = () => undefined;
const deliver = (id: number, body: object) => handlers.get('launcher://reply')?.({ payload: { id, ...body } });
const reply = (id: number, body: object) => act(async () => deliver(id, body));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, cb: (e: { payload: unknown }) => void) => { handlers.set(name, cb); return () => handlers.delete(name); },
  emitTo: async (_to: string, _name: string, payload: string) => {
    const req = JSON.parse(payload) as Asked;
    asked.push(req);
    const body = answer(req);
    // No act() here: this runs inside the one of the key press, and two that overlap stop every later render.
    if (body) queueMicrotask(() => deliver(req.id, body));
  },
}));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onFocusChanged: async (cb: (e: { payload: unknown }) => void) => { handlers.set('focus', cb); return () => {}; } }),
}));

const recorder = { recording: false, elapsed: 0, levels: [] as number[], start: vi.fn(async () => {}), stop: vi.fn(), cancel: vi.fn() };
vi.mock('../components/doc-editor/media/useRecorder', () => ({ useRecorder: () => recorder }));

const { Launcher } = await import('./Launcher');

const field = () => screen.getByRole('combobox', { name: 'Search or capture' });
const type = (value: string) => act(async () => { fireEvent.change(field(), { target: { value } }); });
const press = (key: string, mods: object = {}) => act(async () => { fireEvent.keyDown(field(), { key, ...mods }); });
const sent = (op: string) => asked.filter((r) => r.op === op);
const ROADMAP = { objectId: 'o1', title: 'Roadmap', icon: null, color: null, meta: '' };
/** Eight minutes from now, on a call. */
function soonEvent() {
  const [start, end] = [8, 38].map((m) => new Date(Date.now() + m * 60_000).toISOString());
  const occ = { key: 'e1', calendarId: 'work', start, end, allDay: false, title: 'Design sync', location: null, description: null, attendees: [], videoUrl: 'https://meet.google.com/abc-defg-hij' };
  return { day: isoDayOf(new Date(start)), row: { occ, color: 'blue', time: '10:00–10:30', people: null, past: false, now: false, next: true } };
}

function selectedLabel(): string | null | undefined {
  const o = screen.getAllByRole('option').find((x) => x.getAttribute('aria-selected') === 'true');
  return o?.getAttribute('aria-label') ?? o?.textContent;
}

beforeEach(() => { invoke.mockClear(); asked = []; answer = () => undefined; });

describe('Launcher', () => {
  it("opens on today's note when no calendar has anything ahead", async () => {
    render(<Launcher />);
    expect(selectedLabel()).toContain('Daily note');
    await press('Enter');
    expect(sent('open')).toMatchObject([{ target: { kind: 'day', date: isoDayOf(new Date()) } }]);
  });

  it('shows the next event first, and Enter joins its call', async () => {
    const event = soonEvent();
    answer = ({ op }) => (op === 'start' ? { start: { events: [event], recent: [ROADMAP] } } : { ok: true });
    render(<Launcher />);
    expect(await screen.findByRole('option', { name: /Roadmap/ })).toBeTruthy();
    expect(selectedLabel()).toContain('Design sync');
    // Said aloud with the row: joining starts a recording.
    expect(screen.getByRole('option', { name: /Design sync.*Join/ })).toBeTruthy();
    await press('Enter');
    expect(sent('event')).toMatchObject([{ act: 'join', day: event.day, key: 'e1' }]);
  });

  it('asks again at each opening', async () => {
    render(<Launcher />);
    await act(async () => {});
    const before = sent('start').length;
    await act(async () => { (handlers.get('launcher://key') ?? handlers.get('focus'))?.({ payload: true }); });
    expect(sent('start')).toHaveLength(before + 1);
  });

  it('closing resets the selection, so the next Enter runs the first row', async () => {
    render(<Launcher />);
    await press('ArrowDown');
    await press('ArrowDown');
    expect(selectedLabel()).toBe('Image from clipboard');
    await press('Escape');
    expect(invoke).toHaveBeenCalledWith('launcher_hide', undefined);
    expect(selectedLabel()).toContain('Daily note');
  });

  it('the selection stays on its row when the events arrive above it', async () => {
    render(<Launcher />);
    await act(async () => {});
    await press('ArrowDown');
    expect(selectedLabel()).toBe('Screenshot an area');
    await reply(sent('start')[0].id, { start: { events: [soonEvent()], recent: [] } });
    expect(screen.getByRole('option', { name: /Design sync/ })).toBeTruthy();
    expect(selectedLabel()).toBe('Screenshot an area');
  });
});

describe('Launcher: typing', () => {
  it('Enter pressed before the search answers waits for it, and opens the note it names', async () => {
    render(<Launcher />);
    await type('roadmap');
    await press('Enter');
    await press('Enter');
    expect(sent('search')).toHaveLength(1);
    expect(sent('open')).toHaveLength(0);
    await reply(sent('search')[0].id, { results: [ROADMAP] });
    expect(sent('open')).toMatchObject([{ target: { kind: 'object', objectId: 'o1' } }]);
    expect(sent('capture')).toHaveLength(0);
  });

  it('Enter captures what names no note', async () => {
    answer = ({ op }) => (op === 'search' ? { results: [{ ...ROADMAP, snippet: 'buy milk' }] } : undefined);
    render(<Launcher />);
    await type('buy milk');
    await press('Enter');
    await vi.waitFor(() => expect(sent('capture')).toMatchObject([{ dest: 'inbox', text: 'buy milk' }]));
  });

  it('an Enter for words that were closed meanwhile does nothing', async () => {
    render(<Launcher />);
    await type('roadmap');
    await press('Enter');
    await press('Escape');
    await reply(sent('search')[0].id, { results: [ROADMAP] });
    expect(sent('open')).toHaveLength(0);
  });

  it('an Enter that waits does what the launcher says when the answer comes', async () => {
    render(<Launcher />);
    await type('buy milk');
    await press('Enter');
    await press('Tab');
    await reply(sent('search')[0].id, { results: [] });
    expect(sent('capture')).toMatchObject([{ dest: 'today', text: 'buy milk' }]);
  });

  it('new words after a waiting Enter have their own', async () => {
    render(<Launcher />);
    await type('road');
    await press('Enter');
    await type('buy milk');
    await press('Enter');
    const [old, current] = sent('search');
    await reply(old.id, { results: [ROADMAP] });
    expect(sent('open')).toHaveLength(0);
    await reply(current.id, { results: [] });
    expect(sent('capture')).toMatchObject([{ text: 'buy milk' }]);
  });

  it('closed and typed again, the old Enter stays forgotten', async () => {
    render(<Launcher />);
    await type('roadmap');
    await press('Enter');
    await press('Escape');
    await type('roadmap');
    await reply(sent('search')[0].id, { results: [ROADMAP] });
    expect(sent('open')).toHaveLength(0);
  });

  it('a pointer that moves over the opening list picks nothing for the words just typed', async () => {
    const event = soonEvent();
    answer = ({ op }) => (op === 'start' ? { start: { events: [event], recent: [] } } : undefined);
    render(<Launcher />);
    const row = await screen.findByRole('option', { name: /Design sync/ });
    await type('sync');
    await act(async () => { fireEvent.mouseMove(screen.getByRole('option', { name: /Daily note/ })); });
    await act(async () => { fireEvent.mouseMove(row); });
    await press('Enter');
    expect(sent('event')).toHaveLength(0);
    await reply(sent('search')[0].id, { results: [{ ...ROADMAP, title: 'Sync notes' }] });
    expect(sent('event')).toHaveLength(0);
    expect(sent('open')).toMatchObject([{ target: { kind: 'object', objectId: 'o1' } }]);
  });

  it('a search that failed captures nothing: the next Enter asks again', async () => {
    render(<Launcher />);
    await type('roadmap');
    await vi.waitFor(() => expect(sent('search')).toHaveLength(1));
    await reply(sent('search')[0].id, { error: 'Annoto is not responding' });
    await press('Enter');
    expect(sent('capture')).toHaveLength(0);
    expect(sent('search')).toHaveLength(2);
    await reply(sent('search')[1].id, { results: [ROADMAP] });
    expect(sent('open')).toHaveLength(1);
  });

  it('words that could not be saved come back with the reason', async () => {
    render(<Launcher />);
    await type('buy milk');
    await press('Enter', { metaKey: true });
    expect(field()).toHaveProperty('value', '');
    await reply(sent('capture')[0].id, { error: 'The disk is full' });
    expect(field()).toHaveProperty('value', 'buy milk');
    expect(screen.getByRole('status').textContent).toBe('The disk is full');
  });

  it('⌘↵ captures whatever is found', async () => {
    render(<Launcher />);
    await type('roadmap');
    await press('Tab');
    await press('Enter', { metaKey: true });
    expect(sent('capture')).toMatchObject([{ dest: 'today', text: 'roadmap' }]);
    expect(sent('search')).toHaveLength(0);
  });

  it("an input method's Enter is not ours", async () => {
    render(<Launcher />);
    await type('ro');
    await press('Enter', { isComposing: true });
    expect(sent('search')).toHaveLength(0);
  });

  it('says so when Annoto does not answer', async () => {
    answer = ({ op }) => (op === 'search' ? { error: 'Annoto is not responding' } : undefined);
    render(<Launcher />);
    await type('roadmap');
    await press('Enter');
    expect((await screen.findByRole('status')).textContent).toBe('Annoto is not responding');
  });
});

describe('Launcher tools', () => {
  const tools = () => screen.getByRole('listbox', { name: 'Quick actions' });

  it('come after the rows; ←→ move between them; no image upload', async () => {
    render(<Launcher />);
    expect(tools().querySelectorAll('[role=option]')).toHaveLength(3);
    expect(screen.queryByRole('option', { name: /Choose an image/ })).toBeNull();
    await press('ArrowRight');
    expect(selectedLabel()).toContain('Daily note');
    await press('ArrowDown');
    await press('ArrowRight');
    expect(selectedLabel()).toBe('Image from clipboard');
    await press('ArrowLeft');
    expect(selectedLabel()).toBe('Screenshot an area');
  });

  it('image from clipboard reads the native pasteboard, not navigator.clipboard', async () => {
    invoke.mockImplementation(async (cmd: string) => (cmd === 'launcher_clipboard_image' ? new ArrayBuffer(0) : undefined));
    render(<Launcher />);
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Image from clipboard' })); });
    expect(invoke).toHaveBeenCalledWith('launcher_clipboard_image', undefined);
    expect(screen.getByText('No image on the clipboard')).toBeTruthy();
  });

  it('while recording the tools stay, the mic becomes stop-and-save, the rest are off', () => {
    recorder.recording = true;
    try {
      render(<Launcher />);
      expect(screen.getByRole('option', { name: 'Stop and save the audio note' })).toBeTruthy();
      expect(screen.getByRole('option', { name: 'Screenshot an area' }).hasAttribute('disabled')).toBe(true);
      expect(screen.queryByRole('listbox', { name: 'Results' })).toBeNull();
    } finally {
      recorder.recording = false;
    }
  });

  it('a denied microphone reads as a plain sentence, not the browser error', async () => {
    recorder.start.mockRejectedValueOnce(new DOMException('The request is not allowed by the user agent', 'NotAllowedError'));
    render(<Launcher />);
    await press('ArrowUp');
    expect(selectedLabel()).toBe('Record an audio note');
    await press('Enter');
    expect(screen.getByRole('status').textContent).toMatch(/can't use the microphone/);
  });
});
