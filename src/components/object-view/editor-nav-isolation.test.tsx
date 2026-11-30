import { describe, it, expect } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { paragraphDoc } from '../../lib/editor/content';
import { ObjectView } from './ObjectView';
import type { ViewTarget } from '../../lib/nav/target';

/** Renders ObjectView driven by NavContext's currentTarget (mirrors MainPane). */
function NavDrivenObjectView() {
  const { currentTarget } = useNav();
  if (currentTarget.kind !== 'object') return null;
  return <ObjectView target={currentTarget} />;
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const a = await store.getState().createObject(pageTypeId);
  const b = await store.getState().createObject(pageTypeId);
  await store.getState().loadObjects();
  // Distinct bodies per object.
  await store.getState().saveDoc(a, paragraphDoc('AAA body'));
  await store.getState().saveDoc(b, paragraphDoc('BBB body'));
  return { store, a, b };
}

describe("editor shows the active object's own doc after navigation", () => {
  it('switching objects swaps the editor content (no stale/shared doc)', async () => {
    const { store, a, b } = await setup();

    // Capture openTarget so the test can navigate through NavContext.
    let navigate!: (t: ViewTarget) => void;
    function NavCapture({ children }: { children: React.ReactNode }) {
      const { openTarget } = useNav();
      navigate = openTarget;
      return <>{children}</>;
    }

    render(
      // No onNavigate bridge: this test only verifies that changing currentTarget
      // causes the editor to show the new object's doc. A selectObject bridge call
      // would bump catalogVersion inside the same act(), causing useViewData to
      // re-fetch for the old target and race against the target-key change.
      <NavProvider initial={{ kind: 'object', objectId: a }}>
        <WorkspaceProvider store={store}>
          <NavCapture>
            <NavDrivenObjectView />
          </NavCapture>
        </WorkspaceProvider>
      </NavProvider>,
    );

    // Wait for the async doc load for object a.
    await waitFor(() =>
      expect(screen.getByTestId('doc-editor').textContent).toContain('AAA body'),
    );

    // Navigate to b — currentTarget changes → ObjectView remounts with target b →
    // useViewData fetches b's doc → editor remounts with BBB content.
    await act(async () => { navigate({ kind: 'object', objectId: b }); });

    await waitFor(() => {
      const text = screen.getByTestId('doc-editor').textContent ?? '';
      expect(text).toContain('BBB body');
      expect(text).not.toContain('AAA body');
    });
  });
});
