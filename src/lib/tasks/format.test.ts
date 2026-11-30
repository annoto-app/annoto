import { describe, it, expect } from 'vitest';
import { dueTone, formatDueLabel } from './format';

describe('due display', () => {
  it('calls a due day overdue, today or upcoming against today', () => {
    expect(dueTone('2026-06-09', '2026-06-10')).toBe('overdue');
    expect(dueTone('2026-06-10', '2026-06-10')).toBe('today');
    expect(dueTone('2026-06-11', '2026-06-10')).toBe('upcoming');
  });
  it('labels today as Today and other days as a short date', () => {
    expect(formatDueLabel('2026-06-10', '2026-06-10')).toBe('Today');
    expect(formatDueLabel('2026-06-01', '2026-06-10')).toBe('Jun 1');
  });
});
