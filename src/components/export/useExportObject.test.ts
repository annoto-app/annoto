import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { ExportBridge } from '../../lib/export/desktop';
import { exportObjectToFile, missingFilesText } from './useExportObject';
import { useExportNotice } from './noticeStore';

async function workspace() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const target = await store.getState().createObjectTitled('Q3 / Q4 plan');
  const noteId = await store.getState().createObjectTitled('Trip notes');
  const fileId = await store.getState().saveAttachment(new Blob(['png']), 'view.png');
  await store.getState().saveDoc(noteId, {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Packing' }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'done' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Passport' }] }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'wikilink', attrs: { targetId: target, label: 'old' } }] },
      { type: 'image', attrs: { attachmentId: fileId, title: 'View', caption: '' } },
    ],
  });
  await store.getState().addTag(noteId, 'travel');
  await store.getState().loadObjects();
  return { store, noteId };
}

function bridge(fileName: string | null): ExportBridge & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    chooseFile: vi.fn().mockResolvedValue(fileName),
    chooseFolder: vi.fn(),
    reveal: vi.fn().mockResolvedValue(undefined),
    sink: { write: async (path, content) => { files.set(path, 'text' in content ? content.text : content.base64); } },
  };
}

describe('exportObjectToFile', () => {
  beforeEach(() => useExportNotice.setState({ notice: null }));

  it('writes the note from the store as Markdown, its image beside it, and says so', async () => {
    const { store, noteId } = await workspace();
    const b = bridge('Trip notes.md');
    await exportObjectToFile(store.getState(), noteId, b);
    expect(b.chooseFile).toHaveBeenCalledWith('Trip notes.md');
    const md = b.files.get('Trip notes.md')!;
    expect(md).toMatch(/^---\ntitle: Trip notes\ntype: Page\ntags:\n {2}- travel\n/);
    expect(md).toContain('## Packing\n\n- [x] Passport\n\nSee [[Q3 - Q4 plan|Q3 / Q4 plan]]\n\n![View](attachments/view-');
    expect([...b.files.keys()].some((p) => /^attachments\/view-[\da-f]{8}\.png$/.test(p))).toBe(true);
    expect(useExportNotice.getState().notice).toEqual({ tone: 'done', text: 'Exported “Trip notes.md”.', reveal: 'Trip notes.md' });
  });

  it('does nothing when the dialog is cancelled', async () => {
    const { store, noteId } = await workspace();
    const b = bridge(null);
    await exportObjectToFile(store.getState(), noteId, b);
    expect(b.files.size).toBe(0);
    expect(useExportNotice.getState().notice).toBeNull();
  });

  it('shows why a write failed', async () => {
    const { store, noteId } = await workspace();
    const b = { ...bridge('x.md'), sink: { write: vi.fn().mockRejectedValue("Couldn't write x.md: Permission denied") } };
    await exportObjectToFile(store.getState(), noteId, b);
    expect(useExportNotice.getState().notice).toEqual({ tone: 'error', text: "Couldn't export: Couldn't write x.md: Permission denied" });
  });

  it('says so when the object is gone', async () => {
    const { store } = await workspace();
    await exportObjectToFile(store.getState(), 'nope', bridge('x.md'));
    expect(useExportNotice.getState().notice?.tone).toBe('error');
  });
});

describe('missingFilesText', () => {
  it('counts the files that were not on this device', () => {
    expect(missingFilesText({ notes: 1, files: 0, missingFiles: 0 })).toBe('');
    expect(missingFilesText({ notes: 1, files: 0, missingFiles: 1 })).toBe("1 file wasn't on this device.");
    expect(missingFilesText({ notes: 1, files: 0, missingFiles: 2 })).toBe("2 files weren't on this device.");
  });
});
