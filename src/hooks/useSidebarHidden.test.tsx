import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { setSidebarHidden, toggleSidebar, useSidebarHidden } from './useSidebarHidden';

describe('useSidebarHidden', () => {
  let store: Record<string, string> = {};
  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } });
  });
  afterEach(() => { act(() => setSidebarHidden(false)); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

  it('toggles, tells every reader, and remembers on this device', () => {
    const a = renderHook(() => useSidebarHidden());
    const b = renderHook(() => useSidebarHidden());
    act(() => toggleSidebar());
    expect([a.result.current, b.result.current]).toEqual([true, true]);
    expect(store['annoto-sidebar-hidden']).toBe('1');
    act(() => toggleSidebar());
    expect(a.result.current).toBe(false);
  });

  it('hands focus to the button that brings it back, instead of hiding it with the sidebar', () => {
    document.body.innerHTML = '<nav class="app-sidebar"><button id="row">Row</button></nav><button data-sidebar-toggle>Sidebar</button>';
    document.getElementById('row')!.focus();
    act(() => setSidebarHidden(true));
    expect(document.activeElement).toBe(document.querySelector('[data-sidebar-toggle]'));
  });

  it('leaves focus elsewhere alone', () => {
    document.body.innerHTML = '<input id="note" /><button data-sidebar-toggle>Sidebar</button>';
    document.getElementById('note')!.focus();
    act(() => setSidebarHidden(true));
    expect(document.activeElement?.id).toBe('note');
  });
});
