import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { DAILY_TEMPLATES } from '../../lib/editor/template';
import { runToastAction, useToasts } from '../toast/toastStore';
import { renderStudio } from './studioHarness';

const undo = () => act(() => { runToastAction(useToasts.getState().toasts.at(-1)!.id); });
const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Agenda' }] }, { type: 'taskList', content: [{ type: 'taskItem', content: [{ type: 'paragraph' }] }] }] };
const meeting = { name: 'Standup', templates: { defaultId: 'a', templates: [{ id: 'a', name: 'Short', doc, title: '{{date}}' }, { id: 'b', name: 'Long', doc }] } };
const daily = { name: 'Daily Note', templates: { ...DAILY_TEMPLATES, habits: [{ id: 'h', name: 'Journaling' }], templates: DAILY_TEMPLATES.templates.map((t) => ({ ...t, habitIds: ['h'] })) } };
const sheets = () => within(screen.getByRole('list', { name: 'Templates' })).getAllByRole('button').map((b) => b.querySelector('.sheet__name')?.textContent);
const removeOpen = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More for this template' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete template' }));
};
const type = (label: string, value: string) => {
  const el = screen.getByRole('textbox', { name: label });
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
/** The text in a doc or a set. The editor fills in the rest (to-do ids, an empty last line) a moment after a template opens. */
const words = (value: unknown) => JSON.stringify(value).match(/"text":"[^"]*"/g);
afterEach(() => act(() => useToasts.setState({ toasts: [] })));

describe("a type's templates", () => {
  it('shows each as a small sheet, with when it is used, and opens one', async () => {
    const studio = await renderStudio([daily], { type: 'Daily Note' });
    expect(screen.getByRole('button', { name: 'Workday, Default' })).toBeInTheDocument();
    expect(screen.getByText(/Past days stay blank/)).toBeInTheDocument();
    const weekly = screen.getByRole('button', { name: 'Weekly review, Mondays' });
    expect(weekly.querySelector('.sheet__paper')).toHaveTextContent('Last week');
    fireEvent.click(weekly);
    expect(studio.where()).toMatchObject({ templateId: 'weekly-review' });
    expect(screen.getByRole('textbox', { name: 'Template name' })).toHaveValue('Weekly review');
    fireEvent.click(screen.getByRole('button', { name: 'Daily Note' })); // the way back, in the bar
    expect(sheets()).toEqual(['Workday', 'Weekly review', 'New template']);
  });

  it("makes a type's first template its default and opens it, ready to be named", async () => {
    const studio = await renderStudio([{ name: 'Standup' }], { type: 'Standup' });
    fireEvent.click(screen.getByRole('button', { name: 'New template' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Template name' })).toHaveFocus());
    const set = studio.type('Standup').templates!;
    expect(set.defaultId).toBe(set.templates[0].id);
    expect(screen.getByText('Default')).toBeInTheDocument();
  });

  it('falls back to the type when the template asked for is gone', async () => {
    await renderStudio([meeting], { type: 'Standup', templateId: 'gone' });
    expect(sheets()).toEqual(['Short', 'Long', 'New template']);
  });
});

describe("a template's page", () => {
  it('saves its name, and its title until it is emptied', async () => {
    const studio = await renderStudio([meeting], { type: 'Standup', templateId: 'a' });
    const saved = () => studio.type('Standup').templates!.templates[0];
    type('Template name', 'Quick');
    type('Title of new objects', '{{date}} {{title}}');
    await waitFor(() => expect(saved()).toMatchObject({ name: 'Quick', title: '{{date}} {{title}}' }));
    type('Title of new objects', ' ');
    await waitFor(() => expect(saved()).not.toHaveProperty('title'));
    expect(words(saved().doc)).toEqual(words(doc));
  });

  it('becomes the default', async () => {
    const studio = await renderStudio([meeting], { type: 'Standup', templateId: 'b' });
    fireEvent.click(screen.getByRole('button', { name: 'Set as default' }));
    await waitFor(() => expect(studio.type('Standup').templates!.defaultId).toBe('b'));
    expect(screen.queryByRole('button', { name: 'Set as default' })).toBeNull();
  });

  it('is deleted with an Undo; the default passes on and comes back', async () => {
    const studio = await renderStudio([meeting], { type: 'Standup', templateId: 'a' });
    removeOpen();
    await waitFor(() => expect(sheets()).toEqual(['Long', 'New template']));
    expect(studio.type('Standup').templates!.defaultId).toBe('b');
    undo();
    await waitFor(() => expect(studio.type('Standup').templates).toMatchObject({ defaultId: 'a', templates: [{ id: 'a', name: 'Short', title: '{{date}}' }, { id: 'b', name: 'Long' }] }));
    expect(words(studio.type('Standup').templates)).toEqual(words(meeting.templates));
  });

  it('starts new objects with a tag', async () => {
    const studio = await renderStudio([meeting], { type: 'Standup', templateId: 'a' });
    fireEvent.click(screen.getByRole('button', { name: /add tag/i }));
    const tag = screen.getByRole('combobox', { name: /add tag/i });
    fireEvent.change(tag, { target: { value: 'team' } });
    fireEvent.keyDown(tag, { key: 'Enter' });
    await waitFor(() => expect(studio.type('Standup').templates!.templates[0].tagIds).toHaveLength(1));
  });
});

describe('a Daily note template', () => {
  it('is for a weekday, has no title (the day is its title) and keeps its habits', async () => {
    const studio = await renderStudio([daily], { type: 'Daily Note', templateId: 'workday' });
    expect(screen.queryByRole('textbox', { name: 'Title of new objects' })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Use on' }), { target: { value: '5' } });
    await waitFor(() => expect(studio.type('Daily Note').templates).toMatchObject({ habits: [{ id: 'h' }], templates: [{ weekday: 5 }, { weekday: 1 }] }));
  });

  it('turns a habit on and off for its own days', async () => {
    const studio = await renderStudio([daily], { type: 'Daily Note', templateId: 'workday' });
    fireEvent.click(screen.getByRole('switch', { name: 'Journaling' }));
    await waitFor(() => expect(studio.type('Daily Note').templates!.templates.map((t) => t.habitIds)).toEqual([[], ['h']]));
  });

  it('adds a habit, on in this template only; removing one can be undone', async () => {
    const studio = await renderStudio([daily], { type: 'Daily Note', templateId: 'workday' });
    const set = () => studio.type('Daily Note').templates!;
    fireEvent.change(screen.getByRole('textbox', { name: 'New habit' }), { target: { value: 'Read 20 min' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New habit' }), { key: 'Enter' });
    await waitFor(() => expect(set().habits?.map((h) => h.name)).toEqual(['Journaling', 'Read 20 min']));
    expect(set().templates.map((t) => t.habitIds?.length)).toEqual([2, 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove habit Journaling' }));
    await waitFor(() => expect(set().templates.map((t) => t.habitIds?.length)).toEqual([1, 0]));
    undo();
    await waitFor(() => expect(set().habits?.map((h) => h.name)).toEqual(['Journaling', 'Read 20 min']));
    expect(set().templates.map((t) => t.habitIds?.includes('h'))).toEqual([true, true]);
  });

  it('comes back with its habits when it was the only template', async () => {
    const only = { ...daily, templates: { ...daily.templates, templates: daily.templates.templates.slice(0, 1) } };
    const studio = await renderStudio([only], { type: 'Daily Note', templateId: 'workday' });
    removeOpen();
    await waitFor(() => expect(studio.type('Daily Note').templates).toBeNull());
    undo();
    await waitFor(() => expect(studio.type('Daily Note').templates).toMatchObject({ defaultId: 'workday', habits: [{ id: 'h', name: 'Journaling' }], templates: [{ id: 'workday', habitIds: ['h'] }] }));
    expect(words(studio.type('Daily Note').templates)).toEqual(words(only.templates));
  });

  it('offers habits for daily notes only', async () => {
    await renderStudio([meeting], { type: 'Standup', templateId: 'a' });
    expect(screen.queryByRole('textbox', { name: 'New habit' })).toBeNull();
  });
});
