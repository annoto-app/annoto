// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DueDate } from './DueDateNode';

const docWith = (date: string, label: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'dueDate', attrs: { date, label } }] }],
});

function pillFor(date: string, label: string): HTMLElement {
  const editor = new Editor({ extensions: [StarterKit, DueDate], content: docWith(date, label) });
  const pill = editor.view.dom.querySelector<HTMLElement>('[data-due-date]');
  if (!pill) throw new Error('no pill');
  return pill;
}

describe('DueDate pill', () => {
  afterEach(() => vi.useRealTimers());

  it('labels the day against today, not the label stored when it was written', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 10, 9));
    expect(pillFor('2026-06-10', 'Jun 10').textContent).toBe('Today');
    expect(pillFor('2026-06-09', 'Today').textContent).toBe('Jun 9');
  });

  it('wears the overdue, today or upcoming tone', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 10, 9));
    expect(pillFor('2026-06-09', '').classList).toContain('due-pill--overdue');
    expect(pillFor('2026-06-10', '').classList).toContain('due-pill--today');
    expect(pillFor('2026-06-12', '').classList).toContain('due-pill--upcoming');
  });

  it('wears the repeat glyph and says the rule when it repeats', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 10, 9));
    const editor = new Editor({
      extensions: [StarterKit, DueDate],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'dueDate', attrs: { date: '2026-06-15', label: 'FREQ=WEEKLY;BYDAY=MO', repeat: 'FREQ=WEEKLY;BYDAY=MO' } },
      ] }] },
    });
    const pill = editor.view.dom.querySelector<HTMLElement>('[data-due-date]')!;
    expect(pill.querySelector('svg')).not.toBeNull();
    expect(pill.textContent).toBe('Jun 15');
    expect(pill.querySelector('svg')!.getAttribute('aria-label')).toBe('Every Monday');
    expect(pill.dataset.tooltip).toMatch(/^Every Monday/);
    expect(pill.title).toBe('');
    // Copied out, it reads as the date, not the stored rule.
    expect(editor.getHTML()).toContain('>2026-06-15</span>');
    expect(editor.getHTML()).toContain('data-repeat="FREQ=WEEKLY;BYDAY=MO"');
    editor.destroy();
  });

  it('says its time after the day, also from the label copy an older version kept', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 10, 9));
    const editor = new Editor({
      extensions: [StarterKit, DueDate],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'dueDate', attrs: { date: '2026-06-10', label: 'BYHOUR=21;BYMINUTE=5', time: '21:05' } },
        { type: 'dueDate', attrs: { date: '2026-06-12', label: 'BYHOUR=7;BYMINUTE=30' } },
      ] }] },
    });
    const [today, later] = editor.view.dom.querySelectorAll<HTMLElement>('[data-due-date]');
    expect(today.textContent).toMatch(/^Today (9|21).05/);
    expect(later.textContent).toMatch(/^Jun 12 0?7.30/);
    expect(editor.getHTML()).toContain('data-time="21:05"');
    editor.destroy();
  });

  it('says its time range when it has a length, also from the label copy, and pastes it back', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 10, 9));
    const editor = new Editor({
      extensions: [StarterKit, DueDate],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'dueDate', attrs: { date: '2026-06-10', label: 'BYHOUR=9;BYMINUTE=0;DURATION=PT45M', time: '09:00', duration: 45 } },
        { type: 'dueDate', attrs: { date: '2026-06-12', label: 'BYHOUR=14;BYMINUTE=0;DURATION=PT90M' } },
      ] }] },
    });
    const [today, later] = editor.view.dom.querySelectorAll<HTMLElement>('[data-due-date]');
    expect(today.textContent).toMatch(/^Today 0?9.00\s?(AM)?\s?–\s?0?9.45/);
    expect(later.textContent).toMatch(/^Jun 12 (2|14).00\s?(PM)?\s?–\s?(3|15).30/);
    const html = editor.getHTML();
    expect(html).toContain('data-duration="45"');
    const pasted = new Editor({ extensions: [StarterKit, DueDate], content: html });
    expect(JSON.stringify(pasted.getJSON())).toContain('"duration":45');
    pasted.destroy();
    editor.destroy();
  });

  it('a plain pill has no glyph', () => {
    expect(pillFor('2026-06-12', 'Friday').querySelector('svg')).toBeNull();
  });

  it('falls back to the stored label when the date is malformed', () => {
    const pill = pillFor('soon', 'Someday');
    expect(pill.textContent).toBe('Someday');
    expect(pill.className).toBe('due-pill');
  });
});
