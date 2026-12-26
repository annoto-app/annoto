// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { guardDrops } from './dropGuard';

/** A drag event over `target`; jsdom has no DataTransfer. */
function drag(target: Element, type: 'dragover' | 'drop', types: string[]): DragEvent {
  const e = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(e, 'dataTransfer', { value: { types, dropEffect: 'copy' } });
  target.dispatchEvent(e);
  return e;
}

describe('guardDrops', () => {
  let off = () => {};
  afterEach(() => { off(); document.body.innerHTML = ''; });

  it('refuses a file or a link no part of Annoto takes, so the browser does not open it', () => {
    off = guardDrops();
    for (const type of ['dragover', 'drop'] as const) {
      const file = drag(document.body, type, ['Files']);
      expect(file.defaultPrevented).toBe(true);
      expect(file.dataTransfer?.dropEffect).toBe('none');
      expect(drag(document.body, type, ['text/uri-list', 'text/plain']).defaultPrevented).toBe(true);
    }
  });

  it('leaves alone what a part of Annoto took, words, and a link let go in a field', () => {
    off = guardDrops();
    document.body.innerHTML = '<div id="takes"></div><input />';
    const takes = document.getElementById('takes')!;
    takes.addEventListener('dragover', (e) => e.preventDefault());
    expect(drag(takes, 'dragover', ['Files']).dataTransfer?.dropEffect).toBe('copy');
    expect(drag(document.body, 'drop', ['text/plain']).defaultPrevented).toBe(false);
    const field = document.querySelector('input')!;
    expect(drag(field, 'drop', ['text/uri-list']).defaultPrevented).toBe(false);
    expect(drag(field, 'drop', ['Files']).defaultPrevented).toBe(true); // a field cannot hold a file either
  });
});
