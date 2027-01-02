import { afterEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { openExternal } from './openExternal';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

describe('openExternal', () => {
  it('on the web, a page opens in a new tab, and a call or a mail leaves no empty tab behind', () => {
    const page = { open: vi.fn(), location: { assign: vi.fn() } };
    vi.stubGlobal('window', page);
    openExternal('https://example.com');
    expect(page.open).toHaveBeenCalledExactlyOnceWith('https://example.com', '_blank', 'noopener,noreferrer');
    for (const url of ['tel:+390461000000', 'mailto:info@example.com']) openExternal(url);
    expect(page.location.assign.mock.calls).toEqual([['tel:+390461000000'], ['mailto:info@example.com']]);
    openExternal('javascript:alert(1)');
    expect(page.location.assign).toHaveBeenCalledTimes(2); // never run in this page
  });

  it('on the desktop, the system opens it', () => {
    vi.stubGlobal('isTauri', true);
    openExternal('tel:+390461000000');
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('tel:+390461000000');
  });
});
