import { describe, it, expect } from 'vitest';
import {
  DAILY_TEMPLATES, instantiateTemplate, isBlankDoc, shouldApplyTemplate, pickTemplate, parseTemplateSet, weekdayOf,
} from './template';
import { extractTodos } from './doc';

const workday = DAILY_TEMPLATES.templates[0];

describe('instantiateTemplate', () => {
  it('gives every todo a fresh id, so two days never share a task id', () => {
    const a = extractTodos(instantiateTemplate(workday.doc)).map((t) => t.taskId);
    const b = extractTodos(instantiateTemplate(workday.doc)).map((t) => t.taskId);
    expect(a).toHaveLength(3);
    expect(new Set([...a, ...b]).size).toBe(6);
  });
  it('does not mutate the template', () => {
    const before = JSON.stringify(workday.doc);
    instantiateTemplate(workday.doc);
    expect(JSON.stringify(workday.doc)).toBe(before);
  });
});

describe('shouldApplyTemplate', () => {
  const today = '2026-09-22';
  const base = { hasDoc: false, isDaily: true, title: today, today };
  it('applies to a never-written note of today or the future', () => {
    expect(shouldApplyTemplate(base)).toBe(true);
    expect(shouldApplyTemplate({ ...base, title: '2026-09-30' })).toBe(true);
  });
  it('leaves past days blank — browsing the calendar must not fill history', () => {
    expect(shouldApplyTemplate({ ...base, title: '2026-09-21' })).toBe(false);
  });
  it('never overwrites a written doc (even one the user emptied)', () => {
    expect(shouldApplyTemplate({ ...base, hasDoc: true })).toBe(false);
  });
  it('applies to any other type regardless of title', () => {
    expect(shouldApplyTemplate({ ...base, isDaily: false, title: 'Kickoff' })).toBe(true);
  });
});

describe('pickTemplate', () => {
  it('uses the weekday template on its day, the default otherwise', () => {
    expect(weekdayOf('2026-09-21')).toBe(1); // a Monday
    expect(pickTemplate(DAILY_TEMPLATES, '2026-09-21')?.name).toBe('Weekly review');
    expect(pickTemplate(DAILY_TEMPLATES, '2026-09-22')?.name).toBe('Workday');
  });
  it('ignores weekday rules without a date (non-daily types) and handles no default', () => {
    expect(pickTemplate(DAILY_TEMPLATES, null)?.name).toBe('Workday');
    expect(pickTemplate({ ...DAILY_TEMPLATES, defaultId: null }, '2026-09-22')).toBeNull();
    expect(pickTemplate(null, '2026-09-22')).toBeNull();
  });
});

describe('parseTemplateSet', () => {
  it('reads a bare doc (single-template format) as one default template', () => {
    const set = parseTemplateSet(JSON.stringify(workday.doc))!;
    expect(set.templates).toHaveLength(1);
    expect(set.defaultId).toBe(set.templates[0].id);
  });
  it('treats NULL, cleared and junk as no templates', () => {
    expect(parseTemplateSet(null)).toBeNull();
    expect(parseTemplateSet('')).toBeNull();
    expect(parseTemplateSet('{nope')).toBeNull();
  });
});

describe('isBlankDoc', () => {
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  it('is blank when empty or an untouched template', () => {
    expect(isBlankDoc({ type: 'doc', content: [{ type: 'paragraph' }] }, DAILY_TEMPLATES)).toBe(true);
    expect(isBlankDoc(instantiateTemplate(workday.doc), DAILY_TEMPLATES)).toBe(true);
  });
  it('is not blank once anything is written or linked', () => {
    const typed = { ...workday.doc, content: [...(workday.doc.content ?? []), para('Ship it')] };
    expect(isBlankDoc(typed, DAILY_TEMPLATES)).toBe(false);
    const linked = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: 'x', label: 'Dune' } }] }] };
    expect(isBlankDoc(linked, null)).toBe(false);
  });
});
