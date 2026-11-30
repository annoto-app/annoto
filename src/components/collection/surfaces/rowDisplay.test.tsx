import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { toDisplayRow } from './rowDisplay';
import { buildRowLookups } from './rowLookups';
import type { RowLookups } from './surfaceTypes';
import type { AnnotoObject, ObjectType } from '../../../types/domain';
import type { BlockRow } from '../../../lib/collections/types';

const lookups: RowLookups = {
  typeName: (t) => (t === 'book' ? 'Book' : t),
  typeColor: (t) => (t === 'book' ? 'amber' : undefined),
  typeIcon: () => null,
  taskState: () => null,
  cell: () => null,
};

const taskType: ObjectType = {
  id: 'task', name: 'Task', icon: null, color: null, isBuiltin: false,
  properties: [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }],
  createdAt: '', updatedAt: '',
};

const bookType: ObjectType = {
  id: 'book', name: 'Book', icon: null, color: null, isBuiltin: false,
  properties: [], createdAt: '', updatedAt: '',
};

describe('toDisplayRow', () => {
  it('object row → title/type/color, not a block, not done', () => {
    const o: AnnotoObject = { id: 'o1', typeId: 'book', title: 'Deep Work', properties: { due: '2026-09-20' }, inbox: false, createdAt: '', updatedAt: '' };
    const d = toDisplayRow(o, lookups);
    expect(d).toMatchObject({ id: 'o1', isBlock: false, title: 'Deep Work', done: false, state: null, color: 'amber', typeLabel: 'Book', navable: true });
  });
  it('block row → state/done/due/parent', () => {
    const b: BlockRow = { id: 'b1', entity: 'block', objectId: 'o9', title: 'Call venue', state: 'done', checked: true, due: '2026-09-10', parent: 'Daily', parentTypeId: 'daily', tags: [], created: null };
    const d = toDisplayRow(b, lookups);
    expect(d).toMatchObject({ id: 'b1', isBlock: true, title: 'Call venue', done: true, state: 'done', due: '2026-09-10', typeLabel: 'Daily', navable: true });
  });
  it('block row from a daily note → neutral source chip, readable label', () => {
    const b: BlockRow = { id: 'b2', entity: 'block', objectId: 'd1', title: 'Call venue', state: 'open', checked: false, due: '2026-09-21', parent: '2026-09-21', parentTypeId: 'book', tags: [], created: null };
    const d = toDisplayRow(b, lookups);
    expect(d.color).toBeUndefined();
    expect(d.typeLabel).not.toBe('2026-09-21');
  });
  it('a task that is an object names its type, not itself again', () => {
    const b: BlockRow = { id: 'obj:o5', entity: 'block', objectId: 'o5', title: 'Kitchen', state: 'open', checked: false, due: null, parent: 'Kitchen', parentTypeId: 'book', tags: [], created: null };
    expect(toDisplayRow(b, lookups).typeLabel).toBe('Book');
  });
  it('object row of a status-label type gets state + done from the label', () => {
    const taskLookups = buildRowLookups([taskType]);
    const o: AnnotoObject = { id: 'o2', typeId: 'task', title: 'Ship it', properties: { status: 'Done' }, inbox: false, createdAt: '', updatedAt: '' };
    const d = toDisplayRow(o, taskLookups);
    expect(d.state).toBe('done');
    expect(d.done).toBe(true);
  });
  it('object row of a non-task type keeps state null', () => {
    const taskLookups = buildRowLookups([bookType]);
    const o: AnnotoObject = { id: 'o3', typeId: 'book', title: 'Some Book', properties: {}, inbox: false, createdAt: '', updatedAt: '' };
    const d = toDisplayRow(o, taskLookups);
    expect(d.state).toBeNull();
    expect(d.done).toBe(false);
  });
});

describe('buildRowLookups cells', () => {
  const projectType: ObjectType = {
    id: 'proj', name: 'Project', icon: null, color: null, isBuiltin: false,
    properties: [
      { id: 'p-status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing'] },
      { id: 'p-due', name: 'Due', kind: 'date' },
      { id: 'p-owner', name: 'Owner', kind: 'object' },
    ],
    createdAt: '', updatedAt: '',
  };
  const ada: AnnotoObject = { id: 'ada', typeId: 'person', title: 'Ada Lovelace', properties: {}, inbox: false, createdAt: '', updatedAt: '' };
  const web: AnnotoObject = {
    id: 'web', typeId: 'proj', title: 'Website', inbox: false, createdAt: '2026-11-01T10:00:00Z', updatedAt: '',
    properties: { 'p-status': 'Doing', 'p-due': '2026-12-02', 'p-owner': ['ada', 'gone'] },
  };
  const l = buildRowLookups([projectType], [ada, web], '2026-11-27');
  const text = (n: React.ReactNode) => render(<>{n}</>).container.textContent;

  it('labels property columns by their name, not their id', () => {
    expect(l.colLabel?.('p-due')).toBe('Due');
    expect(l.colLabel?.('parent')).toBe('Source');
    expect(l.colLabel?.('created')).toBe('Created');
  });
  it('formats dates, labels and relations for reading', () => {
    expect(text(l.cell(web, 'p-due'))).toBe('Wed, Dec 2');
    expect(text(l.cell(web, 'p-status'))).toBe('Doing');
    expect(text(l.cell(web, 'p-owner'))).toBe('Ada Lovelace');
    expect(text(l.cell(web, 'created'))).toBe('Sun, Nov 1');
    const fromDaily: BlockRow = { id: 'b', entity: 'block', objectId: 'd', title: 'x', state: 'open', checked: false, due: null, parent: '2026-11-27', parentTypeId: 'daily', tags: [], created: null };
    expect(text(l.cell(fromDaily, 'parent'))).toBe('Fri, Nov 27');
  });
});
