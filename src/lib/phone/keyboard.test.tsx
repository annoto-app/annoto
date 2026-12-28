import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followKeyboard } from './keyboard';

const SCREEN_PX = 844;
const root = document.documentElement;
const screenEl = { getBoundingClientRect: () => ({ bottom: SCREEN_PX }) } as Element;

/** What of the page the person sees: all of it, less what `covered` hides. */
class Seen extends EventTarget {
  scale = 1;
  offsetTop = 0;
  covered = 0;
  get height() { return SCREEN_PX - this.covered; }
  cover(px: number) { this.covered = px; this.dispatchEvent(new Event('resize')); }
}

let seen: Seen;
let stop: () => void;
beforeEach(() => {
  seen = new Seen();
  vi.stubGlobal('visualViewport', seen);
  vi.stubGlobal('scrollTo', vi.fn());
  stop = followKeyboard(screenEl);
});
afterEach(() => { stop(); vi.unstubAllGlobals(); });

describe('followKeyboard', () => {
  it('says how much of the page the keyboard covers, and when it is gone', () => {
    expect(root).not.toHaveAttribute('data-keyboard');
    seen.cover(336);
    expect(root.style.getPropertyValue('--kb')).toBe('336px');
    expect(root).toHaveAttribute('data-keyboard');
    seen.cover(0);
    expect(root.style.getPropertyValue('--kb')).toBe('0px');
    expect(root).not.toHaveAttribute('data-keyboard');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("takes neither the browser's own bar nor a zoomed page for a keyboard", () => {
    seen.cover(80);
    expect(root).not.toHaveAttribute('data-keyboard');
    seen.scale = 2;
    seen.cover(422);
    expect(root).not.toHaveAttribute('data-keyboard');
  });

  it('leaves nothing behind', () => {
    seen.cover(336);
    stop();
    expect(root).not.toHaveAttribute('data-keyboard');
    expect(root.style.getPropertyValue('--kb')).toBe('');
  });
});
