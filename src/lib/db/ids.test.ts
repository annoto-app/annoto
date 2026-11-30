import { describe, it, expect } from 'vitest';
import { newId, nowIso } from './ids';

describe('ids', () => {
  it('newId returns unique uuid-shaped strings', () => {
    const a = newId();
    const b = newId();
    expect(a).not.toEqual(b);
    expect(a).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('nowIso returns an ISO-8601 string', () => {
    expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });
});
