import { describe, it, expect } from 'vitest';
import { objectTaskState, nextLabelChoice, resolveTaskDef } from './statusLabel';
import type { PropertyDef } from '../../types/domain';

const cbDefs: PropertyDef[] = [{ id: 'cb', name: 'Done', kind: 'checkbox' }];
const labelDefs: PropertyDef[] = [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }];

describe('objectTaskState', () => {
  it('checkbox set → its state; unset checkbox → null (not a task yet, #35)', () => {
    expect(objectTaskState({ cb: 'doing' }, cbDefs)).toBe('doing');
    expect(objectTaskState({}, cbDefs)).toBeNull();
    expect(objectTaskState(null, cbDefs)).toBeNull();
  });
  it('status label → mapped state; unset label → open (task-shaped type)', () => {
    expect(objectTaskState({ status: 'Done' }, labelDefs)).toBe('done');
    expect(objectTaskState({}, labelDefs)).toBe('open');
  });
  it('checkbox wins over label; no task source → null', () => {
    expect(objectTaskState({ cb: 'open', status: 'Done' }, [...cbDefs, ...labelDefs])).toBe('open');
    expect(objectTaskState({ x: 1 }, [{ id: 'x', name: 'X', kind: 'text' }])).toBeNull();
  });
});

describe('nextLabelChoice', () => {
  const def: PropertyDef = { id: 's', name: 'S', kind: 'label', choices: ['Todo', 'Doing', 'Done'] };
  const noDoing: PropertyDef = { id: 's', name: 'S', kind: 'label', choices: ['Todo', 'Done'] };
  it('cycles open→Doing→Done→Todo with the def own casing', () => {
    expect(nextLabelChoice(def, 'open')).toBe('Doing');
    expect(nextLabelChoice(def, 'doing')).toBe('Done');
    expect(nextLabelChoice(def, 'done')).toBe('Todo');
  });
  it('skips doing when the def has no Doing choice', () => {
    expect(nextLabelChoice(noDoing, 'open')).toBe('Done');
  });
});

describe('resolveTaskDef', () => {
  it('checkbox def wins, even when a status label also exists', () => {
    const both: PropertyDef[] = [...labelDefs, ...cbDefs];
    expect(resolveTaskDef(both)).toEqual({ kind: 'checkbox', def: cbDefs[0] });
    expect(resolveTaskDef(cbDefs)).toEqual({ kind: 'checkbox', def: cbDefs[0] });
  });
  it('falls back to the status-label def', () => {
    expect(resolveTaskDef(labelDefs)).toEqual({ kind: 'status', def: labelDefs[0] });
  });
  it('null for types with no task-state source', () => {
    const plain: PropertyDef[] = [{ id: 't', name: 'Notes', kind: 'text' }];
    expect(resolveTaskDef(plain)).toBeNull();
    expect(resolveTaskDef([])).toBeNull();
  });
  it('an ordinary category label is not a task source', () => {
    const category: PropertyDef[] = [{ id: 'k', name: 'Kind', kind: 'label', choices: ['Work', 'Personal'] }];
    expect(resolveTaskDef(category)).toBeNull();
  });
});
