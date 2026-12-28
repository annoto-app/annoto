import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { ImportBridge } from '../../lib/import/desktop';
import { memorySource } from '../../lib/import/memorySource';
import { ImportSection } from './ImportSection';

const planned = vi.hoisted(() => ({ then: null as (() => void) | null }));
vi.mock('../../lib/import/plan', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/import/plan')>();
  const planImport: typeof real.planImport = (...args) => {
    const plan = real.planImport(...args);
    // Two microtasks on: the section has the plan, and React has not drawn the preview yet.
    void plan.then(() => null).then(() => planned.then?.(), () => {});
    return plan;
  };
  return { ...real, planImport };
});

const VAULT = {
  'Ideas.md': 'Garden ideas. See [[Shed]] and [[Nowhere]].',
  'Projects/Shed.md': '---\ntype: Project\nStatus: Doing\n---\n- [ ] Order wood',
  'Daily/2026-12-04.md': 'Calm day.',
};

async function renderSection(bridge: ImportBridge) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().createObjectTitled('Ideas');
  await store.getState().loadObjects();
  render(<WorkspaceProvider store={store}><ImportSection bridge={bridge} /></WorkspaceProvider>);
  return store;
}

const bridgeFor = (source: ReturnType<typeof memorySource> | null): ImportBridge => ({
  chooseFolder: vi.fn().mockResolvedValue(source),
  chooseFile: vi.fn().mockResolvedValue(source),
});

describe('ImportSection', () => {
  it('previews the folder, then imports it and says what it made', async () => {
    const store = await renderSection(bridgeFor(memorySource(VAULT, '/Users/sam/Vault')));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder…' }));
    expect(await screen.findByText('Ready to import 2 notes')).toBeInTheDocument();
    expect(screen.getByText('/Users/sam/Vault')).toBeInTheDocument();
    expect(screen.getByText('1 daily note goes to its day.')).toBeInTheDocument();
    expect(screen.getByText('New type: Project.')).toBeInTheDocument();
    expect(screen.getByText(/1 note has the type and title of an object you have/)).toBeInTheDocument();
    expect(screen.getByText("1 link points to a note that isn't in the folder or in Annoto, and stays as text.")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Import copies'));
    expect(screen.getByText('Ready to import 3 notes')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Leave them'));
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('Imported 2 notes')).toBeInTheDocument();
    expect(screen.getByText('1 note was already in Annoto and stayed as it was.')).toBeInTheDocument();
    const titles = store.getState().objects.map((o) => o.title).sort();
    expect(titles).toEqual(['2026-12-04', 'Ideas', 'Shed']);
    expect(store.getState().objectTypes.some((t) => t.name === 'Project')).toBe(true);
    expect(store.getState().tasks.map((t) => t.text)).toContain('Order wood');
  });

  it('stays as it was when the dialog is cancelled, and goes back on Cancel', async () => {
    const bridge = bridgeFor(null);
    await renderSection(bridge);
    fireEvent.click(await screen.findByRole('button', { name: 'One note…' }));
    await waitFor(() => expect(bridge.chooseFile).toHaveBeenCalled());
    expect(await screen.findByText('Import Markdown')).toBeInTheDocument();

    bridge.chooseFolder = vi.fn().mockResolvedValue(memorySource(VAULT));
    fireEvent.click(screen.getByRole('button', { name: 'Choose folder…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Import Markdown')).toBeInTheDocument();
  });

  it('cancels while reading the folder', async () => {
    const source = memorySource(VAULT);
    let release: () => void = () => {};
    const read = source.readTexts;
    source.readTexts = (paths) => new Promise((done) => { release = () => done(read(paths)); });
    await renderSection(bridgeFor(source));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    release();
    expect(await screen.findByText('Import Markdown')).toBeInTheDocument();
  });

  it('cancels in the very moment the reading ends', async () => {
    const source = memorySource(VAULT);
    const read = source.readTexts;
    let cancelled = false;
    source.readTexts = async (paths) => {
      const texts = await read(paths);
      // The next timer: after the plan's last look at the signal, while it lets the window breathe before it ends.
      setTimeout(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        cancelled = true;
      }, 0);
      return texts;
    };
    await renderSection(bridgeFor(source));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder…' }));
    await waitFor(() => expect(cancelled).toBe(true));
    await waitFor(() => expect(screen.queryByText('Reading notes…')).toBeNull());
    expect(screen.getByText('Import Markdown')).toBeInTheDocument();
  });

  it('cancels when the folder is read but the preview is not drawn yet', async () => {
    let cancelled = false;
    planned.then = () => {
      planned.then = null;
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      cancelled = true;
    };
    await renderSection(bridgeFor(memorySource(VAULT)));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder…' }));
    await waitFor(() => expect(cancelled).toBe(true));
    expect(await screen.findByText('Import Markdown')).toBeInTheDocument();
    expect(screen.queryByText(/Ready to import/)).toBeNull();
  });

  it('says why it could not read the folder', async () => {
    await renderSection({ chooseFolder: vi.fn().mockRejectedValue('This folder holds more than 100000 files.'), chooseFile: vi.fn() });
    fireEvent.click(await screen.findByRole('button', { name: 'Choose folder…' }));
    expect(await screen.findByText("Couldn't import")).toBeInTheDocument();
    expect(screen.getByText('This folder holds more than 100000 files.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Another folder…' })).toBeInTheDocument();
  });
});
