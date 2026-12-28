import { afterEach, expect, it, vi } from 'vitest';
import { leaveServer } from './leaveServer';

afterEach(() => vi.unstubAllGlobals());

it('signs this browser out of the server', async () => {
  const server = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', server);
  await leaveServer();
  expect(server).toHaveBeenCalledWith('/api/sign-in', expect.objectContaining({ method: 'DELETE' }));
});

it('does not stop a lock when the server cannot be reached', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  await expect(leaveServer()).resolves.toBeUndefined();
  expect(warn).toHaveBeenCalled();
});
