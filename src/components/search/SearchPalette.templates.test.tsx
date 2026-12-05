import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { todayIso } from '../../lib/date/day';
import { SearchPalette } from './SearchPalette';
import type { ProseMirrorJSON } from '../../types/domain';

const textDoc = (text: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

/** Page, Meeting (Standup default + Retro) and Book (one default template: nothing to ask). */
async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  const meeting = await s.getState().createType({ name: 'Meeting' });
  await s.getState().setTypeTemplates(meeting, {
    defaultId: 'standup',
    templates: [
      { id: 'standup', name: 'Standup', title: '{{date}} – {{title}}', doc: textDoc('Yesterday / Today') },
      { id: 'retro', name: 'Retro', doc: textDoc('What went well?') },
    ],
  });
  const book = await s.getState().createType({ name: 'Book' });
  await s.getState().setTypeTemplates(book, { defaultId: 'review', templates: [{ id: 'review', name: 'Review', doc: textDoc('Verdict') }] });
  return { s, repos, meeting, book };
}

const renderPalette = (s: Awaited<ReturnType<typeof setup>>['s'], props: Partial<Parameters<typeof SearchPalette>[0]> = {}) =>
  render(<NavProvider><WorkspaceProvider store={s}><SearchPalette open onClose={() => {}} {...props} /></WorkspaceProvider></NavProvider>);

const docText = async (repos: Awaited<ReturnType<typeof setup>>['repos'], id: string) => JSON.stringify(await repos.objectDocs.get(id));

describe('quick-create with templates', () => {
  it('asks for the template after the type, the default first, and creates with Enter', async () => {
    const { s, meeting } = await setup();
    renderPalette(s, { view: 'create' });
    const title = screen.getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Sync' } });
    fireEvent.click(screen.getByRole('option', { name: 'Meeting' }));
    expect(screen.getByRole('option', { name: /standup/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: /retro/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /blank/i })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Enter' });
    await waitFor(() => expect(s.getState().objects.find((o) => o.typeId === meeting)?.title).toBe(`${todayIso()} – Sync`));
  });

  it('creates from the template picked with the arrows', async () => {
    const { s, repos, meeting } = await setup();
    renderPalette(s, { view: 'create' });
    fireEvent.click(screen.getByRole('option', { name: 'Meeting' }));
    const title = screen.getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Q3' } });
    fireEvent.keyDown(title, { key: 'ArrowDown' }); // typing the title did not move the highlight off the default
    expect(screen.getByRole('option', { name: /retro/i })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(title, { key: 'Enter' });
    await waitFor(() => expect(s.getState().objects.find((o) => o.typeId === meeting)?.title).toBe('Q3'));
    const id = s.getState().objects.find((o) => o.typeId === meeting)!.id;
    expect(await docText(repos, id)).toContain('What went well?');
  });

  it('skips the step when the only template is the default', async () => {
    const { s, repos, book } = await setup();
    renderPalette(s, { view: 'create' });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Dune' } });
    fireEvent.click(screen.getByRole('option', { name: 'Book' }));
    await waitFor(() => expect(s.getState().objects.find((o) => o.typeId === book)?.title).toBe('Dune'));
    expect(await docText(repos, s.getState().objects.find((o) => o.typeId === book)!.id)).toContain('Verdict');
  });

  it('Escape in the template step goes back to the types', async () => {
    const { s } = await setup();
    const onClose = vi.fn();
    renderPalette(s, { view: 'create', onClose });
    fireEvent.click(screen.getByRole('option', { name: 'Meeting' }));
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('option', { name: 'Book' })).toBeInTheDocument();
  });

  it('⌘K offers "New Meeting from template…", which starts the template step with an empty title', async () => {
    const { s, repos, meeting } = await setup();
    renderPalette(s);
    fireEvent.change(screen.getByLabelText(/search everything/i), { target: { value: 'meeting templ' } });
    fireEvent.click(await screen.findByRole('option', { name: /new meeting from template/i }));
    expect(screen.queryByRole('option', { name: /new book from template/i })).not.toBeInTheDocument();
    const title = screen.getByLabelText('Title');
    expect(title).toHaveValue('');
    fireEvent.change(title, { target: { value: 'Plain' } });
    fireEvent.click(screen.getByRole('option', { name: /blank/i }));
    await waitFor(() => expect(s.getState().objects.find((o) => o.typeId === meeting)?.title).toBe('Plain'));
    expect(await docText(repos, s.getState().objects.find((o) => o.typeId === meeting)!.id)).not.toContain('Yesterday');
  });
});

describe('quick-create with a single type', () => {
  it('⌘N opens straight on the template step when the only type has templates to choose from', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);
    await s.getState().loadObjectTypes();
    await s.getState().setTypeTemplates(pageTypeId, {
      defaultId: 'a', templates: [{ id: 'a', name: 'Brief', doc: textDoc('Goal') }, { id: 'b', name: 'Log', doc: textDoc('Entries') }],
    });
    const onClose = vi.fn();
    renderPalette(s, { view: 'create', onClose });
    expect(screen.getByRole('option', { name: /brief/i })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
    expect(screen.getByLabelText(/search everything/i)).toBeInTheDocument(); // back to the search, not a one-row type step
    expect(onClose).not.toHaveBeenCalled();
  });
});
