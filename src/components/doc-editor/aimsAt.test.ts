import { describe, expect, it } from 'vitest';
import { aimsAt } from './aimsAt';

const sub = { left: 200, right: 400, top: 100, bottom: 300 };

describe('aimsAt', () => {
  it('is true while the pointer cuts the corner toward the submenu', () => {
    expect(aimsAt({ x: 100, y: 120 }, { x: 130, y: 150 }, sub)).toBe(true);
  });
  it('is false going straight down the list, or away', () => {
    expect(aimsAt({ x: 100, y: 120 }, { x: 101, y: 160 }, sub)).toBe(false);
    expect(aimsAt({ x: 100, y: 120 }, { x: 80, y: 130 }, sub)).toBe(false);
  });
  it('works for a submenu opened to the left', () => {
    expect(aimsAt({ x: 500, y: 120 }, { x: 470, y: 150 }, sub)).toBe(true);
  });
});
