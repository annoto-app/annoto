// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { visibilityEnv } from './webBoot';

describe('visibilityEnv', () => {
  it('asks for a sync when the page shows again and when the network goes or comes back, until it is let go', () => {
    const shown = vi.fn();
    const letGo = visibilityEnv().onVisible(shown);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    expect(shown).toHaveBeenCalledTimes(3);

    letGo();
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(shown).toHaveBeenCalledTimes(3);
  });

  it('a hidden page waits until it is shown', () => {
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const shown = vi.fn();
    const letGo = visibilityEnv().onVisible(shown);
    window.dispatchEvent(new Event('online'));
    expect(shown).not.toHaveBeenCalled();
    letGo();
    hidden.mockRestore();
  });
});
