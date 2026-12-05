import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { todayIso } from '../../lib/date/day';
import type { ExportBridge } from '../../lib/export/desktop';
import { ExportSection } from './ExportSection';

async function renderSection(bridge: ExportBridge, { empty = false } = {}) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  if (empty) {
    render(<WorkspaceProvider store={store}><ExportSection bridge={bridge} /></WorkspaceProvider>);
    return store;
  }
  await store.getState().createObjectTitled('Ideas');
  await store.getState().createObjectTitled('Ideas');
  await store.getState().ensureDaily('2026-12-04');
  await store.getState().saveDaily('2026-12-04', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Calm day.' }] }] });
  await store.getState().loadObjects();
  render(<WorkspaceProvider store={store}><ExportSection bridge={bridge} /></WorkspaceProvider>);
  return store;
}

function fakeBridge(folder: string | null = '/Users/sam/Notes/Annoto export') {
  const files = new Map<string, string>();
  const bridge: ExportBridge = {
    chooseFile: vi.fn(),
    chooseFolder: vi.fn().mockResolvedValue(folder),
    reveal: vi.fn().mockResolvedValue(undefined),
    sink: { write: async (path, content) => { files.set(path, 'text' in content ? content.text : content.base64); } },
  };
  return { bridge, files };
}

describe('ExportSection', () => {
  it('shows what the export will make before it runs', async () => {
    await renderSection(fakeBridge().bridge);
    expect(await screen.findByText('3 objects, one Markdown file each')).toBeInTheDocument();
    const tree = screen.getByLabelText('Folders the export makes');
    expect(tree).toHaveTextContent(`Annoto export ${todayIso()}/`);
    expect(tree).toHaveTextContent('Page/2 notes');
    expect(tree).toHaveTextContent('Daily Note/1 note');
    expect(tree).toHaveTextContent('attachments/');
  });

  it('exports everything into the chosen folder and shows the summary', async () => {
    const { bridge, files } = fakeBridge();
    await renderSection(bridge);
    fireEvent.click(await screen.findByRole('button', { name: 'Export…' }));
    expect(await screen.findByText('Exported 3 notes')).toBeInTheDocument();
    expect(bridge.chooseFolder).toHaveBeenCalledWith(`Annoto export ${todayIso()}`);
    expect([...files.keys()].sort()).toEqual(['Daily Note/2026-12-04.md', 'Page/Ideas 2.md', 'Page/Ideas.md']);
    expect(files.get('Daily Note/2026-12-04.md')).toContain('Calm day.');
    expect(screen.getByText('/Users/sam/Notes/Annoto export')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show folder' }));
    expect(bridge.reveal).toHaveBeenCalledWith();
  });

  it('stays as it was when the folder dialog is cancelled', async () => {
    const { bridge, files } = fakeBridge(null);
    await renderSection(bridge);
    fireEvent.click(await screen.findByRole('button', { name: 'Export…' }));
    await waitFor(() => expect(bridge.chooseFolder).toHaveBeenCalled());
    expect(files.size).toBe(0);
    expect(screen.getByRole('button', { name: 'Export…' })).toBeEnabled();
  });

  it('says why an export failed and offers to try again', async () => {
    const { bridge } = fakeBridge();
    bridge.sink.write = vi.fn().mockRejectedValue("Couldn't write Page/Ideas.md: No space left on device");
    await renderSection(bridge);
    fireEvent.click(await screen.findByRole('button', { name: 'Export…' }));
    expect(await screen.findByText("Couldn't write Page/Ideas.md: No space left on device")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says there is nothing to export in an empty workspace, with no button and no folder tree', async () => {
    await renderSection(fakeBridge().bridge, { empty: true });
    expect(await screen.findByText('Nothing to export yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export…' })).toBeNull();
    expect(screen.queryByLabelText('Folders the export makes')).toBeNull();
  });
});
