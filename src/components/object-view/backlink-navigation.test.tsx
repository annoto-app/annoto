import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { wikilinkNodeJSON } from '../../lib/editor/wikilink';
import { ObjectView } from './ObjectView';

/** Renders ObjectView driven by NavContext's currentTarget (mirrors MainPane). */
function NavDrivenObjectView() {
  const { currentTarget } = useNav();
  if (currentTarget.kind !== 'object') return null;
  return <ObjectView target={currentTarget} />;
}

// Reproduction: render the FULL ObjectView, navigate to target, click the
// linked reference, and assert the VISIBLE title changes to the source object.
describe('REPRO backlink navigation in ObjectView', () => {
  it('clicking a linked reference shows the source object', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);

    const target = await repos.objects.create({ typeId: pageTypeId, title: 'Target' });
    const source = await repos.objects.create({ typeId: pageTypeId, title: 'Source' });
    await repos.objectDocs.save(source.id, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'mentions ' }, wikilinkNodeJSON(target.id, 'Target')] }],
    });
    await repos.links.syncForObject(source.id, [target.id]);
    await store.getState().loadObjects();

    render(
      <NavProvider
        initial={{ kind: 'object', objectId: target.id }}
      >
        <WorkspaceProvider store={store}>
          <NavDrivenObjectView />
        </WorkspaceProvider>
      </NavProvider>,
    );

    // On Target: title field shows 'Target'
    await waitFor(() => expect((screen.getByLabelText(/title/i) as HTMLHeadingElement).textContent).toBe('Target'));

    // Linked references live under the Backlinks tab
    fireEvent.click(screen.getByRole('tab', { name: /backlinks/i }));
    // Click the linked reference
    fireEvent.click(screen.getByText(/Source/));

    // Expect the visible title to switch to 'Source'
    await waitFor(() =>
      expect((screen.getByLabelText(/title/i) as HTMLHeadingElement).textContent).toBe('Source'),
    );
  });
});
