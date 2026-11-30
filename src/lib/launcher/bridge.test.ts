import { describe, it, expect, vi } from 'vitest';
import { handleLauncherRequest, parseLauncherRequest, type LauncherDeps } from './bridge';

function deps(): LauncherDeps {
  return {
    searchHits: vi.fn(async () => [{ objectId: 'o1', title: 'Hello', snippet: 'x' }]),
    typeOf: vi.fn(() => ({ name: 'Page', icon: 'file-text', color: null })),
    captureBlock: vi.fn(async () => {}),
    saveAttachment: vi.fn(async () => 'att1'),
    openObject: vi.fn(),
  };
}

describe('parseLauncherRequest', () => {
  it('rejects junk, unknown ops and bad destinations', () => {
    expect(parseLauncherRequest('not json')).toBeNull();
    expect(parseLauncherRequest('{"id":1,"op":"rm"}')).toBeNull();
    expect(parseLauncherRequest('{"id":1,"op":"capture","dest":"trash","text":"x"}')).toBeNull();
    expect(parseLauncherRequest('{"id":1,"op":"search","q":"a"}')).toEqual({ id: 1, op: 'search', q: 'a' });
  });
});

describe('handleLauncherRequest', () => {
  it('search returns id, title and the type to draw the row', async () => {
    expect(await handleLauncherRequest({ id: 3, op: 'search', q: 'he' }, deps())).toEqual({ id: 3, results: [{ objectId: 'o1', title: 'Hello', type: { name: 'Page', icon: 'file-text', color: null } }] });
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
