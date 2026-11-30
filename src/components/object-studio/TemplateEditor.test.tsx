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
});
