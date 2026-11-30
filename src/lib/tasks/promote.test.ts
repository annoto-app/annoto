import { describe, it, expect } from 'vitest';
import type { PropertyDef } from '../../types/domain';
import { buildCarriedProperties } from './promote';

const checkbox: PropertyDef = { id: 'p-check', name: 'Done', kind: 'checkbox' };
const statusLabel: PropertyDef = {
  id: 'p-status',
  name: 'Status',
  kind: 'label',
  choices: ['Todo', 'Doing', 'Done'],
};
const dateDef: PropertyDef = { id: 'p-date', name: 'Deadline', kind: 'date' };

const type = (properties: PropertyDef[]) => ({ properties });

describe('buildCarriedProperties', () => {
  it('carries state onto a checkbox def (open and done)', () => {
    expect(buildCarriedProperties({ state: 'open', date: null }, type([checkbox])))
      .toEqual({ 'p-check': 'open' });
    expect(buildCarriedProperties({ state: 'done', date: null }, type([checkbox])))
      .toEqual({ 'p-check': 'done' });
  });

  it('checkbox def wins over a status label when both exist', () => {
    const props = buildCarriedProperties({ state: 'done', date: null }, type([statusLabel, checkbox]));
    expect(props).toEqual({ 'p-check': 'done' });
  });

  it('open todo carries as the Todo choice on a status-label type', () => {
    expect(buildCarriedProperties({ state: 'open', date: null }, type([statusLabel])))
      .toEqual({ 'p-status': 'Todo' });
  });

  it('done todo carries as the Done choice on a status-label type', () => {
    expect(buildCarriedProperties({ state: 'done', date: null }, type([statusLabel])))
      .toEqual({ 'p-status': 'Done' });
  });

  it('doing todo carries as Doing, or falls back to the open choice when absent', () => {
    expect(buildCarriedProperties({ state: 'doing', date: null }, type([statusLabel])))
      .toEqual({ 'p-status': 'Doing' });
    const noDoing: PropertyDef = { ...statusLabel, choices: ['Todo', 'Done'] };
    expect(buildCarriedProperties({ state: 'doing', date: null }, type([noDoing])))
      .toEqual({ 'p-status': 'Todo' });
  });

  it('carries the todo date onto the first date def, only when set', () => {
    expect(buildCarriedProperties({ state: 'open', date: '2026-07-05' }, type([checkbox, dateDef])))
      .toEqual({ 'p-check': 'open', 'p-date': '2026-07-05' });
    expect(buildCarriedProperties({ state: 'open', date: null }, type([checkbox, dateDef])))
      .toEqual({ 'p-check': 'open' });
  });

  it('returns an empty object when the type has no carry targets', () => {
    const textOnly: PropertyDef = { id: 'p-text', name: 'Notes', kind: 'text' };
    expect(buildCarriedProperties({ state: 'done', date: '2026-07-05' }, type([textOnly])))
      .toEqual({});
  });
});
