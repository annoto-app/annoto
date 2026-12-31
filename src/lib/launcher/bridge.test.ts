import { describe, it, expect, vi } from 'vitest';
import { handleLauncherRequest, parseLauncherRequest, type LauncherDeps } from './bridge';

const HELLO = { objectId: 'o1', title: 'Hello', icon: 'file-text', color: null, meta: '' };

function deps(): LauncherDeps {
  return {
    start: vi.fn(async () => ({ events: [], recent: [] })),
    search: vi.fn(async () => [HELLO]),
    captureBlock: vi.fn(async () => {}),
    saveAttachment: vi.fn(async () => 'att1'),
    open: vi.fn(),
    event: vi.fn(async () => {}),
  };
}

describe('parseLauncherRequest', () => {
  it('rejects junk, unknown ops and bad destinations', () => {
    expect(parseLauncherRequest('not json')).toBeNull();
    expect(parseLauncherRequest('{"id":1,"op":"rm"}')).toBeNull();
    expect(parseLauncherRequest('{"id":1,"op":"capture","dest":"trash","text":"x"}')).toBeNull();
    expect(parseLauncherRequest('{"id":1,"op":"search","q":"a"}')).toEqual({ id: 1, op: 'search', q: 'a' });
  });

  it('opens only an object, a real day or a page of the app', () => {
    const open = (target: unknown) => parseLauncherRequest(JSON.stringify({ id: 1, op: 'open', target }));
    expect(open({ kind: 'day', date: '2026-10-19' })).toMatchObject({ target: { kind: 'day', date: '2026-10-19' } });
    expect(open({ kind: 'object', objectId: 'o1' })).not.toBeNull();
    expect(open({ kind: 'calendar' })).not.toBeNull();
    for (const bad of [undefined, null, { kind: 'day', date: 'today' }, { kind: 'object' }, { kind: 'nowhere' }]) expect(open(bad)).toBeNull();
  });

  it('an event needs its day, its key and something to do', () => {
    const event = { id: 1, op: 'event', act: 'join', day: '2026-10-19', key: 'e1' };
    expect(parseLauncherRequest(JSON.stringify(event))).toEqual(event);
    expect(parseLauncherRequest(JSON.stringify({ ...event, act: 'delete' }))).toBeNull();
    expect(parseLauncherRequest(JSON.stringify({ ...event, key: undefined }))).toBeNull();
  });
});

describe('handleLauncherRequest', () => {
  it('answers a search with its rows, and an empty one without asking', async () => {
    const d = deps();
    expect(await handleLauncherRequest({ id: 3, op: 'search', q: 'he' }, d)).toEqual({ id: 3, results: [HELLO] });
    expect(await handleLauncherRequest({ id: 4, op: 'search', q: ' ' }, d)).toEqual({ id: 4, results: [] });
    expect(d.search).toHaveBeenCalledTimes(1);
  });

  it('opens a day and hands an event over by its name', async () => {
    const d = deps();
    await handleLauncherRequest({ id: 1, op: 'open', target: { kind: 'day', date: '2026-10-19' } }, d);
    expect(d.open).toHaveBeenCalledWith({ kind: 'day', date: '2026-10-19' });
    await handleLauncherRequest({ id: 2, op: 'event', act: 'join', day: '2026-10-19', key: 'e1' }, d);
    expect(d.event).toHaveBeenCalledWith('join', '2026-10-19', 'e1');
  });

  it('text to inbox is title-only; to today is a paragraph', async () => {
    const d = deps();
    await handleLauncherRequest({ id: 1, op: 'capture', dest: 'inbox', text: 'milk' }, d);
    await handleLauncherRequest({ id: 2, op: 'capture', dest: 'today', text: 'milk' }, d);
    expect(d.captureBlock).toHaveBeenNthCalledWith(1, 'inbox', 'milk', null);
    expect(d.captureBlock).toHaveBeenNthCalledWith(2, 'today', 'milk', { type: 'paragraph', content: [{ type: 'text', text: 'milk' }] });
  });

  it('link becomes a linked paragraph; non-web urls are refused', async () => {
    const d = deps();
    await handleLauncherRequest({ id: 1, op: 'link', dest: 'today', url: 'https://a.b' }, d);
    expect(d.captureBlock).toHaveBeenCalledWith('today', 'https://a.b', {
      type: 'paragraph', content: [{ type: 'text', text: 'https://a.b', marks: [{ type: 'link', attrs: { href: 'https://a.b' } }] }],
    });
    expect(await handleLauncherRequest({ id: 2, op: 'link', dest: 'today', url: 'javascript:alert(1)' }, d)).toEqual({ id: 2, error: 'Not a web link' });
  });

  it('audio is saved as an attachment and becomes an audioNote block', async () => {
    const d = deps();
    const reply = await handleLauncherRequest({ id: 1, op: 'media', dest: 'inbox', kind: 'audio', name: 'Memo', mime: 'audio/wav', data: btoa('RIFF'), duration: 2, peaks: [1] }, d);
    expect(reply).toEqual({ id: 1, ok: true });
    expect(d.captureBlock).toHaveBeenCalledWith('inbox', 'Memo', { type: 'audioNote', attrs: { attachmentId: 'att1', title: '', caption: '', duration: 2, peaks: [1] } });
  });

  it('a wrong mime is refused before saving', async () => {
    const d = deps();
    const reply = await handleLauncherRequest({ id: 1, op: 'media', dest: 'inbox', kind: 'image', name: 'x', mime: 'text/plain', data: btoa('x') }, d);
    expect(reply).toHaveProperty('error');
    expect(d.saveAttachment).not.toHaveBeenCalled();
  });

  it('store failures come back as an error reply', async () => {
    const d = { ...deps(), captureBlock: vi.fn(async () => { throw new Error('disk full'); }) };
    expect(await handleLauncherRequest({ id: 9, op: 'capture', dest: 'inbox', text: 'x' }, d)).toEqual({ id: 9, error: 'disk full' });
  });
});
