import { describe, it, expect } from 'vitest';
import {
  DAILY_TEMPLATES, instantiateTemplate, isBlankDoc, shouldApplyTemplate, pickTemplate, parseTemplateSet, weekdayOf,
  templateVars, fillVars, templateTitle, chooseTemplate, templateOptions, needsTemplateChoice, templateFromObject, addTemplate,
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

describe('template variables', () => {
  const vars = { date: '2026-12-04', time: '09:05', title: 'Kickoff' };
  const doc = (...texts: string[]) => ({ type: 'doc', content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });

  it('templateVars reads the local day and a 24-hour time, or the given day', () => {
    const now = new Date(2026, 11, 4, 9, 5);
    expect(templateVars('Kickoff', undefined, now)).toEqual(vars);
    expect(templateVars('Kickoff', '2026-12-25', now).date).toBe('2026-12-25');
  });
  it('fillVars replaces the known variables and leaves anything else alone', () => {
    expect(fillVars('{{date}} at {{ time }} — {{title}} {{who}}', vars)).toBe('2026-12-04 at 09:05 — Kickoff {{who}}');
  });
  it('instantiateTemplate fills text nodes and drops the ones left empty', () => {
    const out = instantiateTemplate(doc('Notes for {{title}}', '{{title}}'), { ...vars, title: '' });
    expect(out.content?.[0].content?.[0].text).toBe('Notes for ');
    expect(out.content?.[1].content).toEqual([]);
  });
  it('instantiateTemplate leaves variables in place without vars', () => {
    expect(instantiateTemplate(doc('{{date}}')).content?.[0].content?.[0].text).toBe('{{date}}');
  });
});

describe('templateTitle', () => {
  const vars = { date: '2026-12-04', time: '09:05', title: '' };
  it('is the typed title when the template has no title', () => {
    expect(templateTitle(undefined, ' Plan ', vars)).toBe('Plan');
    expect(templateTitle('', '', vars)).toBe('');
  });
  it('puts the typed title in {{title}}', () => {
    expect(templateTitle('{{date}} – {{title}}', 'Standup', vars)).toBe('2026-12-04 – Standup');
  });
  it('drops a dangling separator when nothing was typed', () => {
    expect(templateTitle('{{date}} – {{title}}', '', vars)).toBe('2026-12-04');
    expect(templateTitle('{{title}}: notes', '', vars)).toBe('notes');
  });
  it('lets a typed title win over a title without {{title}}', () => {
    expect(templateTitle('Weekly sync {{date}}', 'Q3 planning', vars)).toBe('Q3 planning');
    expect(templateTitle('Weekly sync {{date}}', '', vars)).toBe('Weekly sync 2026-12-04');
  });
});

describe('chooseTemplate', () => {
  it('reads undefined as the default, null as blank, an id as that template', () => {
    expect(chooseTemplate(DAILY_TEMPLATES, undefined)?.id).toBe('workday');
    expect(chooseTemplate(DAILY_TEMPLATES, null)).toBeNull();
    expect(chooseTemplate(DAILY_TEMPLATES, 'weekly-review')?.id).toBe('weekly-review');
    expect(chooseTemplate(DAILY_TEMPLATES, 'gone')).toBeNull();
    expect(chooseTemplate(null, undefined)).toBeNull();
  });
});

describe('templateOptions', () => {
  it('lists the default first, then the rest, then Blank', () => {
    const set = { ...DAILY_TEMPLATES, defaultId: 'weekly-review' };
    expect(templateOptions(set).map((o) => o.id)).toEqual(['weekly-review', 'workday', null]);
  });
  it('asks only when there is a real choice', () => {
    expect(needsTemplateChoice(DAILY_TEMPLATES)).toBe(true);
    expect(needsTemplateChoice({ templates: [workday], defaultId: 'workday' })).toBe(false);
    expect(needsTemplateChoice({ templates: [workday], defaultId: null })).toBe(true);
    expect(needsTemplateChoice(null)).toBe(false);
  });
});

describe('templateFromObject', () => {
  it('copies body, properties and tags, with every todo open again', () => {
    const done = { type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 't1', checked: true, state: 'done' }, content: [{ type: 'paragraph' }] }] }] };
    const t = templateFromObject('Retro', done, { p1: 'Doing' }, ['g1']);
    expect(t).toMatchObject({ name: 'Retro', weekday: null, properties: { p1: 'Doing' }, tagIds: ['g1'] });
    expect(t.doc.content?.[0].content?.[0].attrs).toMatchObject({ checked: false, state: 'open' });
    expect(done.content[0].content[0].attrs.checked).toBe(true); // source untouched
  });
  it('names an untitled object’s template', () => {
    expect(templateFromObject('  ', { type: 'doc' }, null, []).name).toBe('Untitled template');
  });
});

describe('addTemplate', () => {
  it('makes the first template the default and keeps an existing default', () => {
    expect(addTemplate(null, workday)).toEqual({ templates: [workday], defaultId: 'workday' });
    const next = addTemplate({ templates: [workday], defaultId: 'workday', habits: [] }, DAILY_TEMPLATES.templates[1]);
    expect(next.defaultId).toBe('workday');
    expect(next.templates).toHaveLength(2);
    expect(next.habits).toEqual([]);
  });
});

describe('isBlankDoc with variables', () => {
  it('reads a note still equal to its template, variables filled, as blank', () => {
    const set = { templates: [{ ...workday, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Day {{date}} at {{time}}' }] }] } }], defaultId: 'workday' };
    const filled = instantiateTemplate(set.templates[0].doc, { date: '2026-12-04', time: '10:00', title: '' });
    expect(isBlankDoc(filled, set)).toBe(true);
    const written = { type: 'doc', content: [...(filled.content ?? []), { type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] };
    expect(isBlankDoc(written, set)).toBe(false);
  });
});
