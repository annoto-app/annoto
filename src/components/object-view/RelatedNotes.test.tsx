import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ProseMirrorJSON } from '../../types/domain';
import { RelatedNotes } from './RelatedNotes';

const note = (t: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });

function Target() {
  const { currentTarget } = useNav();
  return <span data-testid="target">{currentTarget.kind === 'object' ? currentTarget.objectId : currentTarget.kind}</span>;
}

async function setup(notes: Record<string, string>) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const ids: Record<string, string> = {};
  for (const [title, body] of Object.entries(notes)) {
    ids[title] = await store.getState().createObject(pageTypeId, title);
    await store.getState().saveDoc(ids[title], note(body));
  }
  for (let i = 0; i < 6; i++) {
    const id = await store.getState().createObject(pageTypeId, `Day ${i}`);
    await store.getState().saveDoc(id, note('the team said that the work went well this week, and for the rest with us'));
  }
  render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        <Target />
        <RelatedNotes objectId={ids.Offsite} />
      </WorkspaceProvider>
    </NavProvider>,
  );
  return ids;
}

describe('RelatedNotes', () => {
  it('folded at first; open, it lists the notes most like this one, and one click opens a note', async () => {
    const ids = await setup({
      Offsite: 'Venue and catering for the offsite in Lisbon.',
      'Lisbon venues': 'Three venues in Lisbon with catering, for the offsite.',
      Garden: 'Tomatoes and basil.',
    });
    const toggle = await screen.findByRole('button', { name: 'Related' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Lisbon venues')).toBeNull();

    fireEvent.click(toggle);
    const section = screen.getByRole('region', { name: 'Related' });
    expect(within(section).queryByText('Garden')).toBeNull();
    fireEvent.click(within(section).getByText('Lisbon venues'));
    expect(screen.getByTestId('target')).toHaveTextContent(ids['Lisbon venues']);
  });

  it('is not shown when no note is like this one', async () => {
    await setup({ Offsite: 'Venue and catering for the offsite in Lisbon.', Garden: 'Tomatoes and basil.' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('region', { name: 'Related' })).toBeNull();
  });
});
