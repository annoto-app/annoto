// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCollapsedTypes } from './useCollapsedTypes';

beforeEach(() => {
  localStorage.clear();
});

describe('useCollapsedTypes', () => {
  it('defaults every type to expanded', () => {
    const { result } = renderHook(() => useCollapsedTypes());
    expect(result.current.isExpanded('t1')).toBe(true);
    expect(result.current.isExpanded('anything')).toBe(true);
  });

  it('toggle collapses a type and persists it to localStorage', () => {
    const { result } = renderHook(() => useCollapsedTypes());
    act(() => result.current.toggle('t1'));
    expect(result.current.isExpanded('t1')).toBe(false);
    expect(JSON.parse(localStorage.getItem('annoto-sidebar-collapsed')!)).toEqual({ t1: true });
  });

  it('toggle is per-type and reversible', () => {
    const { result } = renderHook(() => useCollapsedTypes());
    act(() => result.current.toggle('t1'));
    act(() => result.current.toggle('t2'));
    expect(result.current.isExpanded('t1')).toBe(false);
    expect(result.current.isExpanded('t2')).toBe(false);
    act(() => result.current.toggle('t1'));
    expect(result.current.isExpanded('t1')).toBe(true);
    expect(result.current.isExpanded('t2')).toBe(false);
  });

  it('starts folded where asked to, until the person opens it', () => {
    const folded = (id: string) => id !== 'favorites';
    const { result } = renderHook(() => useCollapsedTypes(folded));
    expect(result.current.isExpanded('t1')).toBe(false);
    expect(result.current.isExpanded('favorites')).toBe(true);
    act(() => result.current.toggle('t1'));
    expect(result.current.isExpanded('t1')).toBe(true);
    expect(renderHook(() => useCollapsedTypes(folded)).result.current.isExpanded('t1')).toBe(true);
  });

  it('restores persisted collapse state on a fresh mount (survives reload)', () => {
    localStorage.setItem('annoto-sidebar-collapsed', JSON.stringify({ t1: true }));
    const { result } = renderHook(() => useCollapsedTypes());
    expect(result.current.isExpanded('t1')).toBe(false);
    expect(result.current.isExpanded('t2')).toBe(true);
  });

  it('ignores malformed persisted JSON and falls back to all-expanded', () => {
    localStorage.setItem('annoto-sidebar-collapsed', 'not json');
    const { result } = renderHook(() => useCollapsedTypes());
    expect(result.current.isExpanded('t1')).toBe(true);
  });
});
