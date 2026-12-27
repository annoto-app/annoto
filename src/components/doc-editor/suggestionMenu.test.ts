// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SuggestionProps } from '@tiptap/suggestion';
import { onceLoaded, positionMenu, fitSubmenu, POPOVER_OFFSET_PX } from './suggestionMenu';

const rect = (r: Partial<DOMRect>) => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}), ...r }) as DOMRect;

beforeEach(() => {
  vi.stubGlobal('innerWidth', 1000);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
});

function menuOf(size: { width: number; height: number }) {
  const el = document.createElement('div');
  const inner = document.createElement('ul');
  inner.className = 'slash-menu';
  inner.getBoundingClientRect = () => rect(size);
  el.appendChild(inner);
  return el;
}

describe('onceLoaded', () => {
  it('opens with the first rows, keeps them while the next load, and starts over after closing', () => {
    const seen: string[] = [];
    const props = (loading: boolean, ...items: string[]) => ({ loading, items }) as SuggestionProps<string, string>;
    const menu = onceLoaded<string, string>({
      onStart: ({ items }) => { seen.push(`start ${items}`); },
      onUpdate: ({ items }) => { seen.push(`update ${items}`); },
      onKeyDown: () => true,
      onExit: () => { seen.push('exit'); },
    });
    menu.onStart(props(true));
    menu.onUpdate(props(true));
    expect(seen).toEqual([]);
    menu.onUpdate(props(false, 'Ada'));
    menu.onUpdate(props(true));
    menu.onUpdate(props(false, 'Bo'));
    menu.onExit();
    menu.onStart(props(true));
    menu.onUpdate(props(false, 'Cy'));
    expect(seen).toEqual(['start Ada', 'update Bo', 'exit', 'start Cy']);
  });
});

describe('positionMenu', () => {
  it('opens below the caret when there is room', () => {
    const m = menuOf({ width: 240, height: 200 });
    positionMenu(m, () => rect({ top: 100, bottom: 120, left: 300 }));
    expect(m.style.top).toBe(`${120 + POPOVER_OFFSET_PX}px`);
    expect(m.style.left).toBe('300px');
    expect(m.dataset.side).toBe('bottom');
  });

  it('flips above the caret near the bottom edge', () => {
    const m = menuOf({ width: 240, height: 300 });
    positionMenu(m, () => rect({ top: 700, bottom: 720, left: 300 }));
    expect(m.style.top).toBe(`${700 - 300 - POPOVER_OFFSET_PX}px`);
    expect(m.dataset.side).toBe('top'); // a click-opened one grows upward from the pill
  });

  it('stays inside the right edge', () => {
    const m = menuOf({ width: 240, height: 100 });
    positionMenu(m, () => rect({ top: 100, bottom: 120, left: 900 }));
    expect(m.style.left).toBe(`${1000 - 240 - 8}px`);
  });
});

describe('fitSubmenu', () => {
  it('opens to the left when the right edge would clip it', () => {
    const el = document.createElement('ul');
    el.getBoundingClientRect = () => rect({ top: 100, bottom: 300, left: 850, right: 1060 });
    fitSubmenu(el);
    expect(el.classList.contains('doc-slash-menu--left')).toBe(true);
  });

  it('lifts itself when the bottom edge would clip it', () => {
    const el = document.createElement('ul');
    el.getBoundingClientRect = () => rect({ top: 600, bottom: 850, left: 100, right: 300 });
    fitSubmenu(el);
    expect(el.classList.contains('doc-slash-menu--left')).toBe(false);
    expect(el.style.transform).toBe('translateY(-58px)');
  });
});
