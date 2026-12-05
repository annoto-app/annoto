import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { ProseMirrorJSON } from '../../types/domain';
import { UnlinkedMentions } from './UnlinkedMentions';
import { runToastAction, useToasts } from '../toast/toastStore';

/** A note of one paragraph per line. */
const note = (t: string): ProseMirrorJSON => ({ type: 'doc', content: t.split('\n').map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) });

afterEach(() => useToasts.setState({ toasts: [] }));

/** The last toast's text and its id. */
const lastToast = () => useToasts.getState().toasts.at(-1);

async function setup(mentions: Record<string, string>, title = 'Maya Chen') {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const maya = await store.getState().createObject(pageTypeId, title);
  for (const [title, body] of Object.entries(mentions)) {
    const id = await store.getState().createObject(pageTypeId, title);
    await store.getState().saveDoc(id, note(body));
  }
  render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        <UnlinkedMentions objectId={maya} title={title} />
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

  it('a one-word title lists only its uses as written, and a line said twice once', async () => {
    await setup({
      Daily: 'missing plugins: radio, podcasts. Docs at https://example.com/docs/plugins/index',
      Review: 'Open points: Enabling Plugins.\nOpen points: Enabling Plugins.',
    }, 'Plugins');
    const toggle = await screen.findByRole('button', { name: /Unlinked mentions/ });
    fireEvent.click(toggle);
    const section = screen.getByRole('region', { name: 'Unlinked mentions' });
    expect(within(section).queryByText('Daily')).toBeNull();
    expect(within(section).getAllByRole('button', { name: 'Link' })).toHaveLength(1);
    expect(toggle).toHaveTextContent('2'); // the two places the line stands
  });

  it('Link all in a note links each of its mentions, with an Undo', async () => {
    const { store, maya } = await setup({ Offsite: 'Ask Maya Chen about the venue.\nThen Maya Chen books it.' });
    fireEvent.click(await screen.findByRole('button', { name: /Unlinked mentions/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Link all in Offsite' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Unlinked mentions' })).toBeNull());
    expect((await store.getState().getBacklinks(maya)).length).toBe(1);
    expect(lastToast()?.text).toBe('Linked 2 mentions');

    runToastAction(lastToast()!.id);
    expect(await screen.findByRole('region', { name: 'Unlinked mentions' })).toBeInTheDocument();
    await waitFor(async () => expect(await store.getState().getBacklinks(maya)).toEqual([]));
  });

  it('Ignore takes a line out, with an Undo; Ignore this note takes the note out', async () => {
    await setup({ Offsite: 'Ask Maya Chen about the venue.', Garden: 'Maya Chen waters the beds.' });
    fireEvent.click(await screen.findByRole('button', { name: /Unlinked mentions/ }));
    const section = screen.getByRole('region', { name: 'Unlinked mentions' });
    fireEvent.click(within(section).getByRole('button', { name: 'Ignore', description: /waters the beds/ }));
    await waitFor(() => expect(within(section).queryByText('Garden')).toBeNull());
    expect(lastToast()?.text).toBe('Mention ignored');

    runToastAction(lastToast()!.id);
    expect(await within(section).findByText('Garden')).toBeInTheDocument();

    fireEvent.click(within(section).getAllByRole('button', { name: 'Ignore this note' })[0]);
    await waitFor(() => expect(within(section).getAllByRole('button', { name: 'Ignore this note' })).toHaveLength(1));
    expect(lastToast()?.text).toMatch(/ ignored$/);
  });

  it('shows five notes, then the rest on Show more', async () => {
    const notes = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`Note ${i + 1}`, `Maya Chen, item ${i + 1}.`]));
    await setup(notes);
    fireEvent.click(await screen.findByRole('button', { name: /Unlinked mentions/ }));
    const section = screen.getByRole('region', { name: 'Unlinked mentions' });
    expect(within(section).getAllByRole('button', { name: 'Ignore this note' })).toHaveLength(5);
    fireEvent.click(within(section).getByRole('button', { name: 'Show 2 more notes' }));
    expect(within(section).getAllByRole('button', { name: 'Ignore this note' })).toHaveLength(7);
  });
});
