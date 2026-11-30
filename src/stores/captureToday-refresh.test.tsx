import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { useRef } from 'react';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { WorkspaceProvider } from './WorkspaceContext';
import { useViewData } from './useViewData';
import { todayIso } from '../lib/date/day';
import type { ViewTarget } from '../lib/nav/target';
import type { ProseMirrorJSON } from '../types/domain';

async function harness() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjects();
  await store.getState().loadObjectTypes();
  return { store, repos };
}

function docText(doc: ProseMirrorJSON | null): string {
  if (!doc) return '';
  const out: string[] = [];
  const walk = (n: { text?: string; content?: unknown[] }) => {
    if (typeof n.text === 'string') out.push(n.text);
    (n.content ?? []).forEach((c) => walk(c as { text?: string; content?: unknown[] }));
  };
  walk(doc as unknown as { content?: unknown[] });
  return out.join(' ');
}

// Mirrors TipTap's `useEditor({ content: doc })`: the doc is read ONCE at mount
// and ignored on later prop changes. So the ONLY way new content shows is a
// remount (key change) that happens AFTER the fresh doc is in state.
function MountSnapshotEditor({ doc }: { doc: ProseMirrorJSON }) {
  const snapshot = useRef(docText(doc)).current;
  return <span data-testid="editor">{snapshot}</span>;
}

// Mirrors DayView's editor render: gated on objectId+doc, keyed by docVersion.
function DayEditorProbe({ target }: { target: ViewTarget }) {
  const data = useViewData(target);
  if (data.kind !== 'day' || !data.objectId || !data.doc) {
    return <span data-testid="editor">NONE</span>;
  }
  return <MountSnapshotEditor key={`${data.objectId}:${data.docVersion}`} doc={data.doc} />;
}

describe('captureToToday refreshes the open day editor', () => {
  it('shows the captured text without a stale remount', async () => {
    const { store, repos } = await harness();
    const dailyTypeId = store.getState().objectTypes.find((t) => t.name === 'Daily Note')!.id;
    const today = todayIso();
    const daily = await repos.objects.create({ typeId: dailyTypeId, title: today });
    await repos.objectDocs.save(daily.id, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
    });
    await store.getState().loadObjects();

    render(
      <WorkspaceProvider store={store}>
        <DayEditorProbe target={{ kind: 'day', date: today }} />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('editor').textContent).toContain('hello'));

    await act(async () => {
      await store.getState().captureToToday('buy milk');
    });

    await waitFor(() =>
      expect(screen.getByTestId('editor').textContent).toContain('buy milk'),
    );
  });
});
