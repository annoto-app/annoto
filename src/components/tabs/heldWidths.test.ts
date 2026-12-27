import { describe, expect, it } from 'vitest';
import { heldWidths } from './heldWidths';

describe('heldWidths', () => {
  it('gives the next tab the width of the closed one, so its ✕ lands where that one was', () => {
    expect(heldWidths([100, 140, 110, 120], 1, 2)).toEqual({ widths: [100, 140, 120], shrink: 112 });
  });

  it('stretches the tab before a closed last one over its place, up to where its ✕ was', () => {
    expect(heldWidths([100, 140, 110], 2, 2)).toEqual({ widths: [100, 252], shrink: 0 });
  });
});
