import { describe, it, expect } from 'vitest';
import { propRegistry } from './registry';
import { matchRule, readValue } from './engine';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { EngineData, Rule, SourceDef } from './types';

const page: ObjectType = {
  id: 'page', name: 'Page', icon: null, color: null, isBuiltin: true,
  properties: [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo'] }],
  createdAt: '', updatedAt: '',
};
const src: SourceDef = { entity: 'object', typeIds: 'any' };
const reg = propRegistry(src, [page]);
const obj = (inbox: boolean, props: Record<string, unknown> = {}): AnnotoObject => ({
  id: 'o1', typeId: 'page', title: 'Capture', properties: props, inbox, createdAt: '', updatedAt: '',
});
const data: EngineData = { objects: [], blocks: [], tagsByObject: new Map() };
const r: Rule = { id: 'r', prop: 'inbox', cmp: 'checked' };

describe('inbox pseudo-prop (stored flag)', () => {
  it('is registered as a checkbox built-in on object sources', () => {
    expect(reg.inbox.kind).toBe('checkbox');
  });
  it("readValue → 'done' when the flag is set", () => {
    expect(readValue(obj(true), 'inbox', reg.inbox, 'object', data)).toBe('done');
  });
  it("readValue → 'open' when the flag is clear", () => {
    expect(readValue(obj(false), 'inbox', reg.inbox, 'object', data)).toBe('open');
  });
  it('a flagged item stays in the inbox even after it gains tags/props (configure-then-file)', () => {
    const configured = obj(true, { status: 'Todo' });
    const withTags: EngineData = { objects: [], blocks: [], tagsByObject: new Map([['o1', ['x']]]) };
    expect(readValue(configured, 'inbox', reg.inbox, 'object', withTags)).toBe('done');
  });
  it('matchRule: `inbox checked` selects flagged objects only', () => {
    expect(matchRule(r, obj(true), reg, 'object', data, '2026-09-14')).toBe(true);
    expect(matchRule(r, obj(false, { status: 'Todo' }), reg, 'object', data, '2026-09-14')).toBe(false);
  });
});
