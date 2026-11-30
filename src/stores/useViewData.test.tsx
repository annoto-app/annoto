import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { WorkspaceProvider } from './WorkspaceContext';
import { useViewData } from './useViewData';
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
  return { store, repos, pageTypeId };
}

function ObjectProbe({ target }: { target: ViewTarget }) {
  const data = useViewData(target);
  if (data.kind !== 'object') return null;
  return <span data-testid="bl">{String(data.backlinks.length)}</span>;
}

function DocProbe({ target, seen }: { target: ViewTarget; seen: (ProseMirrorJSON | null)[] }) {
  const data = useViewData(target);
  if (data.kind === 'object') seen.push(data.doc);
  return null;
}

function DocVersionProbe({ target }: { target: ViewTarget }) {
  const data = useViewData(target);
  if (data.kind !== 'object') return null;
  return <span data-testid="dv">{String(data.docVersion)}</span>;
}

function DayProbe({ target }: { target: ViewTarget }) {
  const data = useViewData(target);
  if (data.kind !== 'day') return null;
  return (
    <>
      <span data-testid="oid">{data.objectId ?? 'none'}</span>
      <span data-testid="bl">{String(data.backlinks.length)}</span>
    </>
  );
}

describe('useViewData', () => {
  it('object target loads its own doc + backlinks', async () => {
    const { store, repos, pageTypeId } = await harness();
    const a = await repos.objects.create({ typeId: pageTypeId, title: 'A' });
    const b = await repos.objects.create({ typeId: pageTypeId, title: 'B' });
    await repos.objectDocs.save(b.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: a.id, label: 'A' } }] }] });
    await repos.links.syncForObject(b.id, [a.id]);
    await store.getState().loadObjects();
    render(
      <WorkspaceProvider store={store}>
        <ObjectProbe target={{ kind: 'object', objectId: a.id }} />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('bl').textContent).toBe('1'));
  });

  it('day target with no existing daily note returns null objectId and empty backlinks', async () => {
    const { store } = await harness();
    render(
      <WorkspaceProvider store={store}>
        <DayProbe target={{ kind: 'day', date: '2026-06-15' }} />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('oid').textContent).toBe('none'));
    expect(screen.getByTestId('bl').textContent).toBe('0');
  });

  it('day target with existing daily note resolves to its objectId', async () => {
    const { store, repos } = await harness();

    // Get the dailyNoteTypeId — seeded by migrations and set by loadObjectTypes()
    let dailyNoteTypeId = store.getState().dailyNoteTypeId;
    if (!dailyNoteTypeId) {
      const allTypes = await repos.objectTypes.findAll();
      const dailyType = allTypes.find((t) => t.name === 'Daily Note');
      dailyNoteTypeId = dailyType?.id ?? null;
    }
    expect(dailyNoteTypeId).not.toBeNull();

    const daily = await repos.objects.create({
      typeId: dailyNoteTypeId!,
      title: '2026-06-15',
    });
    await store.getState().loadObjects();

    render(
      <WorkspaceProvider store={store}>
        <DayProbe target={{ kind: 'day', date: '2026-06-15' }} />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('oid').textContent).toBe(daily.id));
    expect(screen.getByTestId('bl').textContent).toBe('0');
  });

  it('catalogVersion bump (same object save) does NOT clear doc to null transiently', async () => {
    const { store, repos, pageTypeId } = await harness();
    const a = await repos.objects.create({ typeId: pageTypeId, title: 'A' });
    const firstDoc: ProseMirrorJSON = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }],
    };
    await repos.objectDocs.save(a.id, firstDoc);
    await store.getState().loadObjects();

    const seen: (ProseMirrorJSON | null)[] = [];
    render(
      <WorkspaceProvider store={store}>
        <DocProbe target={{ kind: 'object', objectId: a.id }} seen={seen} />
      </WorkspaceProvider>,
    );

    // Wait until the initial doc load is reflected
    await waitFor(() =>
      expect(seen.some((d) => d != null && JSON.stringify(d).includes('first'))).toBe(true),
    );

    const firstLoadedIdx = seen.findIndex((d) => d != null);

    // Trigger a catalogVersion bump by saving new doc content for the SAME object
    const secondDoc: ProseMirrorJSON = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'second' }] }],
    };
    await act(async () => {
      await store.getState().saveDoc(a.id, secondDoc);
    });

    // Wait until the updated doc content is visible
    await waitFor(() =>
      expect(seen.some((d) => d != null && JSON.stringify(d).includes('second'))).toBe(true),
    );

    // THE REGRESSION GUARD: doc must never go null after it first loaded
    expect(seen.slice(firstLoadedIdx).every((d) => d != null)).toBe(true);
  });

  it('replacing the doc out-of-band bumps docVersion (editor remounts); a keystroke save does not', async () => {
    const { store, repos, pageTypeId } = await harness();
    const a = await repos.objects.create({ typeId: pageTypeId, title: 'A' });
    await repos.objectDocs.save(a.id, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }],
    });
    await store.getState().loadObjects();

    render(
      <WorkspaceProvider store={store}>
        <DocVersionProbe target={{ kind: 'object', objectId: a.id }} />
      </WorkspaceProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('dv')).toBeTruthy());
    const initial = Number(screen.getByTestId('dv').textContent);

    // A plain keystroke save (editor is the source of truth) must NOT remount.
    await act(async () => {
      await store.getState().saveDoc(a.id, {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'edited' }] }],
      });
    });
    expect(Number(screen.getByTestId('dv').textContent)).toBe(initial);

    // An out-of-band doc replacement (captureToToday appends to the daily doc, but
    // any docReplacedVersion bump is the signal) MUST bump docVersion → remount.
    await act(async () => {
      await store.getState().captureToToday('a note');
    });
    await waitFor(() =>
      expect(Number(screen.getByTestId('dv').textContent)).toBeGreaterThan(initial),
    );
  });

  it("a pull that changed another note's doc leaves this editor mounted; one that changed this note's remounts it", async () => {
    const { store, repos, pageTypeId } = await harness();
    const a = await repos.objects.create({ typeId: pageTypeId, title: 'A' });
    await repos.objectDocs.save(a.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }] });
    await store.getState().loadObjects();
    render(
      <WorkspaceProvider store={store}>
        <DocVersionProbe target={{ kind: 'object', objectId: a.id }} />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('dv')).toBeTruthy());
    const initial = Number(screen.getByTestId('dv').textContent);

    await act(async () => {
      store.setState((s) => ({ docReplacedVersion: s.docReplacedVersion + 1, docReplacedIds: ['another-note'] }));
      await store.getState().loadObjects();
    });
    expect(Number(screen.getByTestId('dv').textContent)).toBe(initial);

    await act(async () => {
      store.setState((s) => ({ docReplacedVersion: s.docReplacedVersion + 1, docReplacedIds: [a.id] }));
    });
    await waitFor(() => expect(Number(screen.getByTestId('dv').textContent)).toBeGreaterThan(initial));
  });
});
