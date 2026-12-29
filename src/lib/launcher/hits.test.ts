import { describe, expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { hitRows, recentRows, type Shelf } from './hits';

const type = (id: string, name: string) => ({ id, name, icon: 'box', color: 'orange', properties: [] }) as unknown as ObjectType;
const object = (id: string, typeId: string, title: string, updatedAt: string) => ({ id, typeId, title, updatedAt, properties: {} }) as unknown as AnnotoObject;
const TODAY = '2026-10-19';
const shelf: Shelf = {
  objectTypes: [type('page', 'Page'), type('project', 'Project'), type('daily', 'Daily note')],
  pageTypeId: 'page',
  dailyNoteTypeId: 'daily',
  objects: [
    object('a', 'project', 'Roadmap', '2026-10-15'), object('b', 'page', 'Ideas', '2026-10-18'), object('c', 'daily', TODAY, '2026-10-19'),
    object('d', 'page', 'Reading', '2026-10-17'), object('e', 'page', 'Travel', '2026-10-16'),
  ],
};

describe('recentRows', () => {
  it('gives the last three changed, without the daily notes, and leaves the store as it was', () => {
    const before = [...shelf.objects];
    expect(recentRows(shelf, TODAY).map((r) => r.title)).toEqual(['Ideas', 'Reading', 'Travel']);
    expect(shelf.objects).toEqual(before);
  });
});

describe('hitRows', () => {
  it("draws the row from the object's type, and quotes the note only when its title does not say why", () => {
    const rows = hitRows([{ objectId: 'a', title: 'Roadmap', snippet: 'the road ahead' }, { objectId: 'b', title: 'Ideas', snippet: 'a road trip' }], 'road', shelf, TODAY);
    expect(rows).toEqual([
      { objectId: 'a', title: 'Roadmap', icon: 'box', color: 'orange', meta: 'Project' },
      { objectId: 'b', title: 'Ideas', icon: 'box', color: 'orange', meta: '', snippet: 'a road trip' },
    ]);
  });

  it('keeps a hit whose object is not loaded', () => {
    expect(hitRows([{ objectId: 'z', title: 'Gone', snippet: '' }], 'gone', shelf, TODAY)).toEqual([{ objectId: 'z', title: 'Gone', icon: null, color: null, meta: '' }]);
  });
});
