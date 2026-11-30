// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reopenAfterRestart, restartOnSync } from './reopen';

describe('a restart that reopens Settings › Sync', () => {
  afterEach(() => sessionStorage.clear());

  it('opens Settings › Sync once after the restart, then Home as usual', () => {
    const reload = vi.fn();
    restartOnSync(reload);
    expect(reload).toHaveBeenCalled();
    expect(reopenAfterRestart()).toEqual({ kind: 'settings', section: 'sync' });
    expect(reopenAfterRestart()).toBeUndefined();
  });

  it('a start without it opens as usual', () => {
    expect(reopenAfterRestart()).toBeUndefined();
  });
});
