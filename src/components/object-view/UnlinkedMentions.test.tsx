import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { ProseMirrorJSON } from '../../types/domain';
import { UnlinkedMentions } from './UnlinkedMentions';

const note = (t: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });

async function setup(mentions: Record<string, string>) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const maya = await store.getState().createObject(pageTypeId, 'Maya Chen');
  for (const [title, body] of Object.entries(mentions)) {
    const id = await store.getState().createObject(pageTypeId, title);
    await store.getState().saveDoc(id, note(body));
  }
  render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        <UnlinkedMentions objectId={maya} title="Maya Chen" />
      </WorkspaceProvider>
    </NavProvider>,
  );
  return { store, maya };
}

describe('UnlinkedMentions', () => {
  it('folded, it says how many plain mentions there are; open, each with its note and its words', async () => {
    await setup({ Offsite: 'Ask Maya Chen about the venue.', Garden: 'Nothing about her.' });
    const toggle = await screen.findByRole('button', { name: /Unlinked mentions/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('1');
    expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const section = screen.getByRole('region', { name: 'Unlinked mentions' });
    expect(within(section).getByText('Offsite')).toBeInTheDocument();
    expect(within(section).getByText('Maya Chen', { selector: 'mark' }).parentElement).toHaveTextContent('Ask Maya Chen about the venue.');
  });

  it('Link turns the mention into a link and the section goes once none is left', async () => {
    const { store, maya } = await setup({ Offsite: 'Ask Maya Chen about the venue.' });
    fireEvent.click(await screen.findByRole('button', { name: /Unlinked mentions/ }));
    const link = screen.getByRole('button', { name: 'Link' });
    expect(link).toHaveAccessibleDescription('Ask Maya Chen about the venue.');

    fireEvent.click(link);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Unlinked mentions' })).toBeNull());
    expect((await store.getState().getBacklinks(maya)).length).toBe(1);
  });

  it('shows nothing when no other note names the object', async () => {
    const { store, maya } = await setup({ Garden: 'Nothing here.' });
    expect(await store.getState().getUnlinkedMentions(maya)).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Unlinked mentions' })).toBeNull();
  });
});
