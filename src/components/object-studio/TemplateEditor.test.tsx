import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TemplateEditor } from './TemplateEditor';
import type { ObjectType } from '../../types/domain';
import { DAILY_TEMPLATES } from '../../lib/editor/template';

const daily: ObjectType = {
  id: 't-daily', name: 'Daily Note', icon: 'calendar', color: 'red', isBuiltin: true,
  properties: [], templates: DAILY_TEMPLATES, createdAt: '', updatedAt: '',
};

describe('TemplateEditor', () => {
  it('lists templates with their default and weekday tags', () => {
    render(<TemplateEditor type={daily} isDaily onSave={() => {}} />);
    expect(screen.getByRole('button', { name: /Workday.*Default/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Weekly review.*Mon/ })).toBeTruthy();
    expect(screen.getByText(/Past days stay blank/)).toBeTruthy();
  });

  it('makes the selected template the default', () => {
    const onSave = vi.fn();
    render(<TemplateEditor type={daily} isDaily onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: /Weekly review/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Set as default' }));
    expect(onSave).toHaveBeenCalledWith({ ...DAILY_TEMPLATES, defaultId: 'weekly-review' });
  });

  it('deleting the default hands it to the next template; deleting the last stores none', () => {
    const onSave = vi.fn();
    const { rerender } = render(<TemplateEditor type={daily} isDaily onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onSave).toHaveBeenLastCalledWith({ templates: [DAILY_TEMPLATES.templates[1]], defaultId: 'weekly-review' });
    const one = { ...daily, templates: { templates: [DAILY_TEMPLATES.templates[1]], defaultId: 'weekly-review' } };
    rerender(<TemplateEditor type={one} isDaily onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onSave).toHaveBeenLastCalledWith(null);
  });

  it('pins a template to a weekday', () => {
    const onSave = vi.fn();
    render(<TemplateEditor type={daily} isDaily onSave={onSave} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Use on' }), { target: { value: '5' } });
    expect(onSave.mock.calls[0][0].templates[0].weekday).toBe(5);
  });

  describe('habits (daily only)', () => {
    const withHabits: ObjectType = {
      ...daily,
      templates: {
        ...DAILY_TEMPLATES,
        habits: [{ id: 'h-j', name: 'Journaling' }],
        templates: DAILY_TEMPLATES.templates.map((t) => ({ ...t, habitIds: ['h-j'] })),
      },
    };

    it('keeps habits when other template settings change', () => {
      const onSave = vi.fn();
      render(<TemplateEditor type={withHabits} isDaily onSave={onSave} />);
      fireEvent.click(screen.getByRole('button', { name: /Weekly review/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Set as default' }));
      expect(onSave.mock.calls[0][0].habits).toEqual([{ id: 'h-j', name: 'Journaling' }]);
    });

    it('adds a habit and tracks it on the selected template', () => {
      const onSave = vi.fn();
      render(<TemplateEditor type={daily} isDaily onSave={onSave} />);
      const input = screen.getByRole('textbox', { name: 'New habit' });
      fireEvent.change(input, { target: { value: 'Read 20 min' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      const saved = onSave.mock.calls[0][0];
      expect(saved.habits).toHaveLength(1);
      expect(saved.habits[0].name).toBe('Read 20 min');
      expect(saved.templates[0].habitIds).toEqual([saved.habits[0].id]);
      expect(saved.templates[1].habitIds ?? []).toEqual([]);
    });

    it('toggles a habit off for the selected template only', () => {
      const onSave = vi.fn();
      render(<TemplateEditor type={withHabits} isDaily onSave={onSave} />);
      fireEvent.click(screen.getByRole('button', { name: 'Journaling', pressed: true }));
      const saved = onSave.mock.calls[0][0];
      expect(saved.templates[0].habitIds).toEqual([]);
      expect(saved.templates[1].habitIds).toEqual(['h-j']);
    });

    it('removes a habit from every template', () => {
      const onSave = vi.fn();
      render(<TemplateEditor type={withHabits} isDaily onSave={onSave} />);
      fireEvent.click(screen.getByRole('button', { name: 'Remove habit Journaling' }));
      const saved = onSave.mock.calls[0][0];
      expect(saved.habits ?? []).toEqual([]);
      expect(saved.templates.every((t: { habitIds?: string[] }) => (t.habitIds ?? []).length === 0)).toBe(true);
    });

    it('is not offered for non-daily types', () => {
      render(<TemplateEditor type={{ ...daily, name: 'Page' }} isDaily={false} onSave={() => {}} />);
      expect(screen.queryByRole('textbox', { name: 'New habit' })).toBeNull();
    });
  });

  describe('title and defaults', () => {
    const meeting: ObjectType = { ...daily, id: 't-meeting', name: 'Meeting', isBuiltin: false };

    it('saves a title pattern on blur', () => {
      const onSave = vi.fn();
      render(<TemplateEditor type={meeting} isDaily={false} onSave={onSave} />);
      const title = screen.getByRole('textbox', { name: 'Title of new objects' });
      fireEvent.change(title, { target: { value: '{{date}} {{title}}' } });
      fireEvent.blur(title);
      expect(onSave.mock.calls[0][0].templates[0].title).toBe('{{date}} {{title}}');
    });

    it('clears the title pattern when emptied', () => {
      const onSave = vi.fn();
      const withTitle = { ...meeting, templates: { ...DAILY_TEMPLATES, templates: DAILY_TEMPLATES.templates.map((t) => ({ ...t, title: 'x' })) } };
      render(<TemplateEditor type={withTitle} isDaily={false} onSave={onSave} />);
      const title = screen.getByRole('textbox', { name: 'Title of new objects' });
      fireEvent.change(title, { target: { value: '  ' } });
      fireEvent.blur(title);
      expect(onSave.mock.calls[0][0].templates[0]).not.toHaveProperty('title');
    });

    it('has no title field for daily notes (their title is the day)', () => {
      render(<TemplateEditor type={daily} isDaily onSave={() => {}} />);
      expect(screen.queryByRole('textbox', { name: 'Title of new objects' })).toBeNull();
    });

    it('opens on the template asked for', () => {
      render(<TemplateEditor type={meeting} isDaily={false} onSave={() => {}} initialTemplateId="weekly-review" />);
      expect(screen.getByRole('button', { name: /weekly review/i })).toHaveAttribute('aria-pressed', 'true');
    });

    it('shows the defaults slot for the selected template and saves its changes', () => {
      const onSave = vi.fn();
      render(<TemplateEditor type={meeting} isDaily={false} onSave={onSave}
        renderDefaults={(t, change) => <button type="button" onClick={() => change({ tagIds: ['g1'] })}>defaults of {t.name}</button>} />);
      fireEvent.click(screen.getByRole('button', { name: 'defaults of Workday' }));
      expect(onSave.mock.calls[0][0].templates[0].tagIds).toEqual(['g1']);
    });
  });
});
