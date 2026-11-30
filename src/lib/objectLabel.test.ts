import { describe, it, expect } from 'vitest';
import { objectLabel } from './objectLabel';
import { shortDate } from './date/day';

describe('objectLabel', () => {
  it('renders an ISO daily-note title as a readable day', () => {
    expect(objectLabel('2026-09-21')).toBe(shortDate('2026-09-21'));
    expect(objectLabel('2026-09-21')).not.toBe('2026-09-21');
  });
  it('passes ordinary titles through and names empty ones', () => {
    expect(objectLabel('Release retrospective')).toBe('Release retrospective');
    expect(objectLabel('Notes 2026-09-21')).toBe('Notes 2026-09-21');
    expect(objectLabel('')).toBe('Untitled');
    expect(objectLabel(null)).toBe('Untitled');
  });
});

describe('pluralLabel', () => {
  it('names a group of objects in plain English', async () => {
    const { pluralLabel } = await import('./objectLabel');
    expect(['Book', 'Person', 'Company', 'Day', 'Class', 'Box'].map(pluralLabel))
      .toEqual(['Books', 'People', 'Companies', 'Days', 'Classes', 'Boxes']);
  });
});
