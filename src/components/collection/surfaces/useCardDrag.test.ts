import { describe, expect, it } from 'vitest';
import { edgeStep } from './useCardDrag';

describe('edgeStep', () => {
  it('scrolls toward the edge the pointer is near, and not in the middle', () => {
    expect(edgeStep(110, 100, 500)).toBeLessThan(0);
    expect(edgeStep(300, 100, 500)).toBe(0);
    expect(edgeStep(490, 100, 500)).toBeGreaterThan(0);
  });
});
