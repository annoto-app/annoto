import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { TemplateDefaults } from './TemplateDefaults';
import type { ObjectTemplate, ObjectType } from '../../types/domain';

const template: ObjectTemplate = { id: 'tp', name: 'Standup', doc: { type: 'doc' }, properties: { 'p-status': 'Open' } };

async function setup(t: ObjectTemplate = template) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((x) => x.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const work = await repos.tags.findOrCreate('work');
  await store.getState().loadTags();
  const type: ObjectType = {
    id: 'ty', name: 'Meeting', icon: null, color: null, isBuiltin: false, createdAt: '', updatedAt: '',
    properties: [{ id: 'p-status', name: 'Status', kind: 'text' }],
  };
  const onChange = vi.fn();
  render(<NavProvider><WorkspaceProvider store={store}><TemplateDefaults type={type} template={t} onChange={onChange} /></WorkspaceProvider></NavProvider>);
  return { store, onChange, work };
}

describe('TemplateDefaults', () => {
  it("shows the template's property values and saves an edit", async () => {
    const { onChange } = await setup();
    expect(screen.getByText('Open')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Open'));
    const input = screen.getByDisplayValue('Open');
    fireEvent.change(input, { target: { value: 'Closed' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith({ properties: { 'p-status': 'Closed' } });
  });

  it('adds a tag by name, creating it when new', async () => {
    const { onChange, work, store } = await setup({ ...template, tagIds: [] });
    fireEvent.click(screen.getByRole('button', { name: /add tag/i }));
    const input = screen.getByRole('combobox', { name: /add tag/i });
    fireEvent.change(input, { target: { value: 'Work' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ tagIds: [work.id] }));
    fireEvent.click(screen.getByRole('button', { name: /add tag/i }));
    const again = screen.getByRole('combobox', { name: /add tag/i });
    fireEvent.change(again, { target: { value: 'weekly' } });
    fireEvent.keyDown(again, { key: 'Enter' });
    await waitFor(() => expect(store.getState().tags.some((t) => t.name === 'weekly')).toBe(true));
  });

  it('removes a tag', async () => {
    const db = await setup({ ...template, tagIds: [] });
    db.onChange.mockClear();
    // Re-render with the tag set (the parent saves and passes the new template back).
    render(
      <NavProvider><WorkspaceProvider store={db.store}>
        <TemplateDefaults type={{ id: 'ty', name: 'M', icon: null, color: null, isBuiltin: false, properties: [], createdAt: '', updatedAt: '' }}
          template={{ ...template, tagIds: [db.work.id] }} onChange={db.onChange} />
      </WorkspaceProvider></NavProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /remove tag work/i }));
    expect(db.onChange).toHaveBeenCalledWith({ tagIds: [] });
  });
});
