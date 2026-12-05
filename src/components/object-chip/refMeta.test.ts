import { describe, it, expect } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { refMeta } from './refMeta';

const TODAY = '2026-12-05';
const ctx = { pageTypeId: 'page', dailyNoteTypeId: 'daily', today: TODAY };
const obj = (typeId: string, title: string, properties: Record<string, unknown> | null = null): AnnotoObject =>
  ({ id: 'o', typeId, title, properties, inbox: false, createdAt: '', updatedAt: '' });
const type = (id: string, name: string, properties: ObjectType['properties'] = []): ObjectType =>
  ({ id, name, icon: null, color: null, isBuiltin: false, properties, createdAt: '', updatedAt: '' });

describe('refMeta', () => {
  it('says nothing for a page: most objects are pages', () => {
    expect(refMeta(obj('page', 'Finance · Budgeting'), type('page', 'Page'), ctx)).toBe('');
  });

  it('gives a meeting its date, so two meetings with one title read apart', () => {
    const meeting = type('m', 'Meeting', [{ id: 'when', name: 'Date', kind: 'date' }]);
    expect(refMeta(obj('m', 'Weekly dev review', { when: '2026-11-28' }), meeting, ctx)).toBe('Sat, Nov 28');
    expect(refMeta(obj('m', 'Weekly dev review', { when: '2025-11-28' }), meeting, ctx)).toBe('Nov 28, 2025');
    expect(refMeta(obj('m', 'Weekly dev review'), meeting, ctx)).toBe('Meeting');
  });

  it('gives a daily note its year only when it is not this one (its title is the day)', () => {
    expect(refMeta(obj('daily', '2026-07-20'), type('daily', 'Daily Note'), ctx)).toBe('');
    expect(refMeta(obj('daily', '2025-07-20'), type('daily', 'Daily Note'), ctx)).toBe('2025');
  });

  it('names any other type', () => {
    expect(refMeta(obj('p', 'Website relaunch'), type('p', 'Project'), ctx)).toBe('Project');
  });
});
